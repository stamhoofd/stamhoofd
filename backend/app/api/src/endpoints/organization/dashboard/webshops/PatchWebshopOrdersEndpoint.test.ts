import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import { Order, OrganizationFactory, Token, UserFactory, WebshopFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Cart,
    CartItem,
    Customer,
    OrderData,
    OrderStatus,
    PaymentMethod,
    Permissions,
    PrivateOrder,
    Product,
    ProductPrice,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { v4 as uuidv4 } from 'uuid';
import { SessionService } from '../../../../services/SessionService.js';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { PatchWebshopOrdersEndpoint } from './PatchWebshopOrdersEndpoint.js';

describe('Endpoint.PatchWebshopOrders', () => {
    const endpoint = new PatchWebshopOrdersEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test('Manually created orders use the webshop default language', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();
        const token = await SessionService.createSession(user);

        const freeProductPrice = ProductPrice.create({ name: 'Free', price: 0, stock: 100 });
        const product = Product.create({ name: 'Product', stock: 100, prices: [freeProductPrice] });

        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.patch({ defaultLanguage: Language.French }),
            products: [product],
        }).create();

        const orderData = OrderData.create({
            paymentMethod: PaymentMethod.Unknown,
            cart: Cart.create({
                items: [CartItem.create({ product, productPrice: freeProductPrice, amount: 1 })],
            }),
            customer: Customer.create({
                firstName: 'John',
                lastName: 'Doe',
                email: 'john@example.com',
            }),
        });

        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patchArray.addPut(
            PrivateOrder.create({
                id: uuidv4(),
                data: orderData,
                webshopId: webshop.id,
            }),
        );

        const r = Request.buildJson(
            'PATCH',
            `/webshop/${webshop.id}/orders`,
            organization.getApiHost(),
            patchArray,
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toHaveLength(1);
        expect(response.body[0].consumerLanguage).toEqual(Language.French);

        // Persisted in the dedicated column
        const orderModel = (await Order.getByID(response.body[0].id))!;
        expect(orderModel.consumerLanguage).toEqual(Language.French);
    });

    test('The customer data of an anonymized order cannot change, its status can', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        const productPrice = ProductPrice.create({ name: 'Free', price: 0, stock: 100 });
        const product = Product.create({ name: 'Product', stock: 100, prices: [productPrice] });
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            products: [product],
        }).create();

        const send = async (patchArray: PatchableArrayAutoEncoder<PrivateOrder>) => {
            const r = Request.buildJson(
                'PATCH',
                `/webshop/${webshop.id}/orders`,
                organization.getApiHost(),
                patchArray,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;
            return await testServer.test(endpoint, r);
        };

        const create: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        create.addPut(
            PrivateOrder.create({
                id: uuidv4(),
                webshopId: webshop.id,
                data: OrderData.create({
                    paymentMethod: PaymentMethod.Unknown,
                    cart: Cart.create({
                        items: [CartItem.create({ product, productPrice, amount: 1 })],
                    }),
                    customer: Customer.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        email: 'john@example.com',
                    }),
                }),
            }),
        );
        const orderId = (await send(create)).body[0].id;
        const order = (await Order.getByID(orderId))!;
        order.anonymizedAt = new Date();
        await order.save();

        const withCustomer: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        withCustomer.addPatch(
            PrivateOrder.patch({
                id: orderId,
                data: OrderData.patch({ customer: Customer.patch({ firstName: 'Jane' }) }),
            }),
        );
        await expect(send(withCustomer)).rejects.toThrow(
            STExpect.simpleError({ code: 'order_anonymized' }),
        );
        expect((await Order.getByID(orderId))!.data.customer.firstName).toBe('John');

        const withStatus: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        withStatus.addPatch(PrivateOrder.patch({ id: orderId, status: OrderStatus.Completed }));
        const response = await send(withStatus);
        expect((await Order.getByID(orderId))!.status).toBe(OrderStatus.Completed);
        // So the dashboard can show the order as read-only
        expect(response.body[0].anonymizedAt).toBeInstanceOf(Date);
    });
});
