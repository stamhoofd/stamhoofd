import { I18n } from '@stamhoofd/backend-i18n';
import {
    BalanceItemFactory,
    BalanceItemPayment,
    Email,
    Order,
    OrganizationFactory,
    Payment,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemType,
    Cart,
    CartItem,
    Customer,
    LimitedFilteredRequest,
    OrderData,
    PaymentMethod,
    PaymentStatus,
    Permissions,
    Product,
    ProductPrice,
    TranslatedString,
} from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import './payments.js';
import { ContextInstance } from '../helpers/Context.js';

describe('EmailRecipientLoader.Payment', () => {
    test('[Regression] an email about an order has its articles in the language of the recipient', async () => {
        TestUtils.setEnvironment('locales', {
            [Country.Belgium]: [Language.Dutch, Language.French],
        });
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const price = ProductPrice.create({ price: 10_00_00 });
        const product = Product.create({
            name: TranslatedString.create({ nl: 'Kaasplank', fr: 'Planche de fromages' }),
            prices: [price],
        });
        const order = new Order();
        order.organizationId = organization.id;
        order.webshopId = webshop.id;
        order.consumerLanguage = Language.French;
        order.data = OrderData.create({
            paymentMethod: PaymentMethod.Transfer,
            cart: Cart.create({ items: [CartItem.create({ product, productPrice: price })] }),
            customer: Customer.create({ firstName: 'Marie', email: 'marie@example.com' }),
        });
        await order.save();

        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            orderId: order.id,
            type: BalanceItemType.Order,
            amount: 1,
            unitPrice: 10_00_00,
            relations: new Map([
                [
                    BalanceItemRelationType.Webshop,
                    BalanceItemRelation.create({ id: webshop.id, name: webshop.meta.name }),
                ],
            ]),
        }).create();
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Pending;
        payment.price = 10_00_00;
        await payment.save();
        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.organizationId = organization.id;
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.price = 10_00_00;
        await balanceItemPayment.save();

        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const getRecipient = async (allowedLanguages: Language[] | null = null) => {
            const { results } = await ContextInstance.startForUser(admin, organization, () =>
                I18n.runWithLocale(new I18n(Language.Dutch, Country.Belgium), () =>
                    Email.recipientLoaders
                        .get(EmailRecipientFilterType.Payment)!
                        .fetch(
                            new LimitedFilteredRequest({ filter: { id: payment.id }, limit: 10 }),
                            null,
                            undefined,
                            { allowedLanguages },
                        ),
                ),
            );
            expect(results).toHaveLength(1);
            const table = results[0].replacements.find((r) => r.token === 'overviewTable')!;
            return { email: results[0].email, language: results[0].language, table: table.html };
        };

        expect(await getRecipient()).toEqual({
            email: 'marie@example.com',
            language: Language.French,
            table: expect.stringContaining('Planche de fromages'),
        });

        // An email that is only written in Dutch
        expect(await getRecipient([Language.Dutch])).toEqual({
            email: 'marie@example.com',
            language: Language.Dutch,
            table: expect.stringContaining('Kaasplank'),
        });

        const user = await new UserFactory({ organization }).create();
        user.language = Language.French;
        await user.save();
        payment.payingUserId = user.id;
        await payment.save();
        expect(await getRecipient()).toEqual({
            email: user.email,
            language: Language.French,
            table: expect.stringContaining('Planche de fromages'),
        });
        expect(await getRecipient([Language.Dutch])).toEqual({
            email: user.email,
            language: Language.Dutch,
            table: expect.stringContaining('Kaasplank'),
        });
    });
});
