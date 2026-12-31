import { Request } from '@stamhoofd/node-endpoints';
import {
    OrderFactory,
    OrganizationFactory,
    UserFactory,
    WebshopDiscountCode,
    WebshopFactory,
} from '@stamhoofd/models';
import type { User } from '@stamhoofd/models';
import {
    Cart,
    CartItem,
    OrderData,
    OrderStatus,
    Product,
    WebshopAuthType,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { OrderLimit } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { STExpect } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetWebshopCustomerEndpoint } from './GetWebshopCustomerEndpoint.js';

describe('Endpoint.GetWebshopCustomer', () => {
    const endpoint = new GetWebshopCustomerEndpoint();

    async function setup() {
        const organization = await new OrganizationFactory({}).create();
        const first = Product.create({ name: 'First' });
        const second = Product.create({ name: 'Second' });
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            products: [first, second],
            meta: WebshopMetaData.patch({ authType: WebshopAuthType.Required }),
        }).create();
        webshop.meta.orderLimits = [OrderLimit.create({ maximum: 5 })];
        await webshop.save();

        const createOrder = async (
            user: User,
            amounts: [Product, number][],
            { status = OrderStatus.Created, shop = webshop } = {},
        ) => {
            const items = amounts.map(([product, amount]) =>
                CartItem.create({ product, productPrice: product.prices[0], amount }),
            );
            const order = await new OrderFactory({
                webshop: shop,
                data: OrderData.create({ cart: Cart.create({ items }) }),
            }).create();
            order.userId = user.id;
            order.status = status;
            await order.save();
        };
        const getAmounts = async (user: User | null) => {
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/customer`,
                organization.getApiHost(),
                [],
            );
            if (user) {
                const token = await SessionService.createSession(user);
                r.headers.authorization = 'Bearer ' + token.accessToken;
            }
            const { body } = await testServer.test(endpoint, r);
            return Object.fromEntries(body.orderedAmounts.map((a) => [a.productId, a.amount]));
        };
        return { organization, webshop, first, second, createOrder, getAmounts };
    }

    test('Adds up the orders of the signed in customer that still count', async () => {
        const { organization, first, second, createOrder, getAmounts } = await setup();
        const user = await new UserFactory({ organization }).create();
        const other = await new UserFactory({ organization }).create();
        const otherWebshop = await new WebshopFactory({
            organizationId: organization.id,
            products: [first],
        }).create();
        expect(await getAmounts(user)).toEqual({});

        // Also several items of the same product
        await createOrder(user, [
            [first, 1],
            [first, 2],
            [second, 1],
        ]);
        await createOrder(user, [[first, 1]], { status: OrderStatus.Completed });
        await createOrder(user, [[first, 1]], { status: OrderStatus.Canceled });
        await createOrder(user, [[first, 1]], { status: OrderStatus.Deleted });
        await createOrder(user, [[first, 1]], { shop: otherWebshop });
        await createOrder(other, [[second, 4]]);

        expect(await getAmounts(user)).toEqual({ [first.id]: 4, [second.id]: 1 });
        expect(await getAmounts(other)).toEqual({ [second.id]: 4 });
        await expect(getAmounts(null)).rejects.toThrow(STExpect.errorWithCode('not_authenticated'));
    });

    test('Only counts orders for a webshop with order limits that requires customers to sign in', async () => {
        const { organization, webshop, first, createOrder, getAmounts } = await setup();
        const user = await new UserFactory({ organization }).create();
        await createOrder(user, [[first, 1]]);

        const { orderLimits } = webshop.meta;
        webshop.meta.orderLimits = [];
        await webshop.save();
        expect(await getAmounts(user)).toEqual({});

        webshop.meta.orderLimits = orderLimits;
        webshop.meta.authType = WebshopAuthType.Disabled;
        await webshop.save();
        expect(await getAmounts(user)).toEqual({});
    });

    test('Returns the discount codes that can still be used', async () => {
        const { organization, webshop } = await setup();
        webshop.meta.authType = WebshopAuthType.Disabled;
        await webshop.save();

        for (const code of ['VALID', 'USED', 'OTHER']) {
            const model = new WebshopDiscountCode();
            model.organizationId = organization.id;
            model.webshopId = webshop.id;
            model.code = code;
            model.maximumUsage = 1;
            model.usageCount = code === 'USED' ? 1 : 0;
            await model.save();
        }

        const r = Request.buildJson(
            'POST',
            `/webshop/${webshop.id}/customer`,
            organization.getApiHost(),
            ['VALID', 'USED', 'UNKNOWN'],
        );
        const { body } = await testServer.test(endpoint, r);
        expect(body.discountCodes.map((c) => c.code)).toEqual(['VALID']);
    });

    describe('reserved discount codes', () => {
        async function setupCodes(authType: WebshopAuthType) {
            const organization = await new OrganizationFactory({}).create();
            const webshop = await new WebshopFactory({
                organizationId: organization.id,
                meta: WebshopMetaData.create({ authType }),
            }).create();
            const domain = `${uuidv4()}.example.com`;
            const user = await new UserFactory({ organization, email: 'jose@' + domain }).create();
            const token = await SessionService.createSession(user);

            const createCode = async (code: string, options: Partial<WebshopDiscountCode>) => {
                const model = new WebshopDiscountCode();
                model.organizationId = organization.id;
                model.webshopId = webshop.id;
                model.code = code;
                Object.assign(model, options);
                await model.save();
            };
            await createCode('OWN', { email: 'Jose@' + domain, unlockedProductIds: ['a'] });
            await createCode('USED', { email: user.email, maximumUsage: 1, usageCount: 1 });
            await createCode('ACCENT', { email: 'josé@' + domain });
            await createCode('OTHER', { email: 'other@' + domain });
            await createCode('OPEN', {});

            return async (codes: string[]) => {
                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/customer`,
                    organization.getApiHost(),
                    codes,
                );
                r.headers.authorization = 'Bearer ' + token.accessToken;
                return (await testServer.test(endpoint, r)).body.discountCodes;
            };
        }

        test('a webshop that requires a login adds their own codes and refuses those of others', async () => {
            const check = await setupCodes(WebshopAuthType.Required);

            const own = await check([]);
            expect(own.map((c) => c.code)).toEqual(['OWN']);
            expect(own[0].unlockedProductIds).toEqual(['a']);

            const all = await check(['OPEN', 'OTHER', 'OWN']);
            expect(all.map((c) => c.code).sort()).toEqual(['OPEN', 'OWN']);
        });

        test('other webshops do not look at the email address', async () => {
            const check = await setupCodes(WebshopAuthType.Disabled);
            expect(await check([])).toEqual([]);
            const codes = await check(['OTHER']);
            expect(codes.map((c) => c.code)).toEqual(['OTHER']);
        });
    });
});
