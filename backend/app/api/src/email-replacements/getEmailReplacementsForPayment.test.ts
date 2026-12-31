import { Order, OrganizationFactory, WebshopFactory } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemPaymentDetailed,
    BalanceItemRelation,
    BalanceItemRelationType,
    OrderData,
    PaymentGeneral,
    PaymentMethod,
    PaymentStatus,
    TranslatedString,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';

import {
    buildReplacementOptions,
    getEmailReplacementsForPayment,
} from './getEmailReplacementsForPayment.js';
import { Multilingual } from '@stamhoofd/structures/webshops/Multilingual.js';

test.each([
    { meta: WebshopMetaData.patch({ defaultLanguage: Multilingual }), prefix: '/fr' },
    { meta: WebshopMetaData.patch({}), prefix: '' },
])('The order link has the language of the customer: "$prefix"', async ({ meta, prefix }) => {
    const organization = await new OrganizationFactory({}).create();
    const webshop = await new WebshopFactory({
        organizationId: organization.id,
        meta,
    }).create();
    const order = new Order();
    order.organizationId = organization.id;
    order.webshopId = webshop.id;
    order.consumerLanguage = Language.French;
    order.data = OrderData.create({ paymentMethod: PaymentMethod.Transfer });
    await order.save();

    const payment = PaymentGeneral.create({
        method: PaymentMethod.Transfer,
        status: PaymentStatus.Pending,
        price: 10_00_00,
        balanceItemPayments: [
            BalanceItemPaymentDetailed.create({
                price: 10_00_00,
                balanceItem: BalanceItem.create({
                    organizationId: organization.id,
                    orderId: order.id,
                    relations: new Map([
                        [
                            BalanceItemRelationType.Webshop,
                            BalanceItemRelation.create({
                                id: webshop.id,
                                name: TranslatedString.create('Webshop'),
                            }),
                        ],
                    ]),
                }),
            }),
        ],
    });
    const replacements = getEmailReplacementsForPayment(
        payment,
        await buildReplacementOptions([payment]),
    );

    const orderUrl = replacements.find((r) => r.token === 'orderUrl')?.value;
    expect(orderUrl).toMatch(
        new RegExp(`^https://[^/]+${prefix}/${webshop.uri}/order/${order.id}$`),
    );
    expect(replacements.find((r) => r.token === 'paymentUrl')?.value).toBe(orderUrl);
});
