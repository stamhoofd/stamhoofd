import type { BalanceItem, Organization, User } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    BalanceItemPayment,
    GroupFactory,
    MemberFactory,
    MolliePayment,
    OrderFactory,
    OrganizationFactory,
    Payment,
    RegistrationFactory,
    StripePaymentIntent,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { PaymentGeneral } from '@stamhoofd/structures';
import {
    PaymentCustomer,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    PermissionRoleDetailed,
    Permissions,
    ResourcePermissions,
    TransferSettings,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { ContextInstance } from '../../../helpers/Context.js';
import { SessionService } from '../../../services/SessionService.js';
import { ExchangePaymentEndpoint } from './ExchangePaymentEndpoint.js';
import { GetPaymentEndpoint } from './GetPaymentEndpoint.js';

type Host = Organization | null;

async function read(
    endpoint: Endpoint<any, any, any, any>,
    method: 'GET' | 'POST',
    payment: Payment,
    user: User | null,
    host: Host,
) {
    const request = Request.buildJson(
        method,
        '/payments/' + payment.id,
        host ? host.getApiHost() : undefined,
    );
    if (user) {
        const token = await SessionService.createSession(user);
        request.headers.authorization = 'Bearer ' + token.accessToken;
    }
    return await testServer.test<PaymentGeneral>(endpoint, request);
}

const get = async (payment: Payment, user: User, host: Host) =>
    await read(new GetPaymentEndpoint(), 'GET', payment, user, host);

const exchange = async (payment: Payment, user: User | null, host: Host) =>
    await read(new ExchangePaymentEndpoint(), 'POST', payment, user, host);

async function createPaymentWithCustomer(
    organization: Organization,
    options: {
        payingUser?: User;
        payingOrganization?: Organization;
        memberId?: string;
        withBalanceItem?: boolean;
    } = {},
) {
    const payment = new Payment();
    payment.organizationId = organization.id;
    payment.method = PaymentMethod.Transfer;
    payment.status = PaymentStatus.Succeeded;
    payment.price = 10_0000;
    payment.customer = PaymentCustomer.create({
        firstName: 'Jan',
        lastName: 'Peeters',
        email: 'jan.peeters@example.com',
        phone: '+32470123456',
    });
    payment.transferDescription = 'Lidgeld Jan Peeters';
    payment.transferSettings = TransferSettings.create({ iban: 'BE54334445542534' });
    payment.payingUserId = options.payingUser?.id ?? null;
    payment.payingOrganizationId = options.payingOrganization?.id ?? null;
    await payment.save();

    if (options.withBalanceItem) {
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            memberId: options.memberId,
            userId: options.payingUser?.id,
            payingOrganizationId: options.payingOrganization?.id,
            amount: 1,
            unitPrice: payment.price,
        }).create();
        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.organizationId = organization.id;
        balanceItemPayment.price = payment.price;
        await balanceItemPayment.save();
    }
    return payment;
}

async function createAdmin(organization: Organization, permissions?: Permissions) {
    return await new UserFactory({
        organization,
        permissions: permissions ?? Permissions.create({ level: PermissionLevel.Full }),
    }).create();
}

const denied = STExpect.errorWithCode('permission_denied');

describe('Endpoint.GetPayment', () => {
    describe.each(['organization', 'platform'] as const)('userMode %s', (userMode) => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', userMode);
        });

        const createUser = async (organization: Organization) =>
            await new UserFactory({
                organization: userMode === 'organization' ? organization : undefined,
            }).create();

        describe('payments without balance items', () => {
            test('a signed-in user without permissions cannot read the payment', async () => {
                const organization = await new OrganizationFactory({}).create();
                const otherOrganization = await new OrganizationFactory({}).create();
                const payment = await createPaymentWithCustomer(organization);

                const user = await createUser(organization);
                const otherUser = await createUser(otherOrganization);

                await expect(get(payment, user, organization)).rejects.toThrow(denied);
                await expect(get(payment, otherUser, otherOrganization)).rejects.toThrow(denied);
                await expect(exchange(payment, user, organization)).rejects.toThrow(denied);
                await expect(exchange(payment, null, organization)).rejects.toThrow(denied);
            });

            test('an admin of another organization cannot read the payment', async () => {
                const organization = await new OrganizationFactory({}).create();
                const otherOrganization = await new OrganizationFactory({}).create();
                const payment = await createPaymentWithCustomer(organization);
                const admin = await createAdmin(otherOrganization);

                await expect(get(payment, admin, otherOrganization)).rejects.toThrow(denied);
            });

            test('an admin without payment rights cannot read the payment', async () => {
                const organization = await new OrganizationFactory({}).create();
                const payment = await createPaymentWithCustomer(organization);
                const admin = await createAdmin(
                    organization,
                    Permissions.create({ level: PermissionLevel.Read }),
                );

                await expect(get(payment, admin, organization)).rejects.toThrow(denied);
            });

            test('an admin with payment rights can read the payment', async () => {
                const role = PermissionRoleDetailed.create({
                    name: 'Payments',
                    accessRights: [AccessRight.OrganizationManagePayments],
                });
                const organization = await new OrganizationFactory({ roles: [role] }).create();
                const payment = await createPaymentWithCustomer(organization);
                const admin = await createAdmin(
                    organization,
                    Permissions.create({ level: PermissionLevel.None, roles: [role] }),
                );

                const response = await get(payment, admin, organization);
                expect(response.body.customer?.email).toBe('jan.peeters@example.com');
            });

            test('the paying user can read the payment, also after returning from the payment provider', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await createUser(organization);
                const payment = await createPaymentWithCustomer(organization, { payingUser: user });

                expect((await get(payment, user, organization)).body.id).toBe(payment.id);
                expect((await exchange(payment, user, organization)).body.id).toBe(payment.id);
            });

            test('a recent payment of a webshop order can be polled without signing in', async () => {
                const organization = await new OrganizationFactory({}).create();
                const webshop = await new WebshopFactory({
                    organizationId: organization.id,
                }).create();
                const order = await new OrderFactory({
                    webshop,
                    paymentMethod: PaymentMethod.Transfer,
                }).create();
                const payment = await createPaymentWithCustomer(organization);
                order.paymentId = payment.id;
                await order.save();

                expect((await exchange(payment, null, organization)).body.id).toBe(payment.id);
            });

            test('a payment without balance items does not pass along with an accessible payment', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await createUser(organization);
                const ownPayment = await createPaymentWithCustomer(organization, {
                    payingUser: user,
                    withBalanceItem: true,
                });
                const otherPayment = await createPaymentWithCustomer(organization);

                await ContextInstance.startForUser(user, organization, async () => {
                    expect(
                        await AuthenticatedStructures.paymentsGeneral([ownPayment], true),
                    ).toHaveLength(1);
                    await expect(
                        AuthenticatedStructures.paymentsGeneral([ownPayment, otherPayment], true),
                    ).rejects.toThrow(denied);
                });
            });
        });

        describe('payments with balance items', () => {
            test('the user of a member can read the payment, other users cannot', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await createUser(organization);
                const member = await new MemberFactory({ organization, user }).create();
                const payment = await createPaymentWithCustomer(organization, {
                    memberId: member.id,
                    withBalanceItem: true,
                });
                const otherUser = await createUser(organization);

                expect((await get(payment, user, organization)).body.id).toBe(payment.id);
                expect((await exchange(payment, user, organization)).body.id).toBe(payment.id);
                await expect(get(payment, otherUser, organization)).rejects.toThrow(denied);
            });

            test('an admin can read the payment', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await createUser(organization);
                const payment = await createPaymentWithCustomer(organization, {
                    payingUser: user,
                    withBalanceItem: true,
                });
                const admin = await createAdmin(organization);

                const response = await get(payment, admin, organization);
                expect(response.body.balanceItemPayments).toHaveLength(1);
            });
        });
    });

    describe('platform', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        test('without organization scope, a payment without balance items is only returned to its payer and to payment admins', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const payer = await new UserFactory({}).create();
            const payment = await createPaymentWithCustomer(organization, { payingUser: payer });

            const stranger = await new UserFactory({}).create();
            const otherAdmin = await createAdmin(otherOrganization);
            const admin = await createAdmin(organization);

            await expect(get(payment, stranger, null)).rejects.toThrow(denied);
            await expect(get(payment, otherAdmin, null)).rejects.toThrow(denied);
            expect((await get(payment, payer, null)).body.id).toBe(payment.id);
            expect((await get(payment, admin, null)).body.id).toBe(payment.id);
        });

        test.each([true, false])(
            'the paying organization can read its payment from its own scope (with balance item: %s)',
            async (withBalanceItem) => {
                const organization = await new OrganizationFactory({}).create();
                const payingOrganization = await new OrganizationFactory({}).create();
                const payment = await createPaymentWithCustomer(organization, {
                    payingOrganization,
                    withBalanceItem,
                });

                const payingAdmin = await createAdmin(payingOrganization);
                const readAdmin = await createAdmin(
                    payingOrganization,
                    Permissions.create({ level: PermissionLevel.Read }),
                );
                const unrelatedOrganization = await new OrganizationFactory({}).create();
                const unrelatedAdmin = await createAdmin(unrelatedOrganization);

                expect((await get(payment, payingAdmin, payingOrganization)).body.id).toBe(
                    payment.id,
                );
                expect((await exchange(payment, payingAdmin, payingOrganization)).body.id).toBe(
                    payment.id,
                );
                await expect(get(payment, readAdmin, payingOrganization)).rejects.toThrow(denied);
                await expect(get(payment, unrelatedAdmin, unrelatedOrganization)).rejects.toThrow(
                    denied,
                );
            },
        );
    });
});

describe('Endpoint.GetPaymentEndpoint', () => {
    const endpoint = new GetPaymentEndpoint();

    const getPayment = async ({
        payment,
        organization,
        user,
    }: {
        payment: Payment;
        organization: Organization;
        user: User;
    }) => {
        const token = await SessionService.createSession(user);

        const request = Request.get({
            path: '/payments/' + payment.id,
            host: organization.getApiHost(),
            headers: {
                authorization: 'Bearer ' + token.accessToken,
            },
        });

        return testServer.test<PaymentGeneral>(endpoint, request);
    };

    const createFinanceUser = async (organization: Organization) => {
        return await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
    };

    const createBalanceItemFor = async (organization: Organization, payer: User) => {
        return await new BalanceItemFactory({
            organizationId: organization.id,
            userId: payer.id,
            amount: 1,
            unitPrice: 10_00,
        }).create();
    };

    const createPayment = async ({
        organization,
        balanceItem,
        method,
        provider,
    }: {
        organization: Organization;
        balanceItem: BalanceItem;
        method: PaymentMethod;
        provider: PaymentProvider | null;
    }) => {
        const payment = new Payment();
        payment.method = method;
        payment.provider = provider;
        payment.status = PaymentStatus.Succeeded;
        payment.organizationId = organization.id;
        payment.price = 10_00;
        await payment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.price = 10_00;
        balanceItemPayment.organizationId = organization.id;
        await balanceItemPayment.save();

        return payment;
    };

    const createMolliePayment = async (organization: Organization, balanceItem: BalanceItem) => {
        const payment = await createPayment({
            organization,
            balanceItem,
            method: PaymentMethod.Bancontact,
            provider: PaymentProvider.Mollie,
        });

        const molliePayment = new MolliePayment();
        molliePayment.paymentId = payment.id;
        molliePayment.mollieId = 'tr_test' + payment.id.substring(0, 8);
        await molliePayment.save();

        return { payment, molliePayment };
    };

    describe('Provider payment id', () => {
        test('an administrator who manages payments receives the Mollie id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFinanceUser(organization);
            const payer = await new UserFactory({ organization }).create();
            const { payment, molliePayment } = await createMolliePayment(
                organization,
                await createBalanceItemFor(organization, payer),
            );

            const response = await getPayment({ payment, organization, user: admin });

            expect(response.status).toBe(200);
            expect(response.body.providerPaymentId).toBe(molliePayment.mollieId);
        });

        test('an administrator who manages payments receives the Stripe payment intent id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFinanceUser(organization);
            const payer = await new UserFactory({ organization }).create();
            const payment = await createPayment({
                organization,
                balanceItem: await createBalanceItemFor(organization, payer),
                method: PaymentMethod.Bancontact,
                provider: PaymentProvider.Stripe,
            });

            const intent = new StripePaymentIntent();
            intent.paymentId = payment.id;
            intent.stripeIntentId = 'pi_test' + payment.id.substring(0, 8);
            intent.organizationId = organization.id;
            await intent.save();

            const response = await getPayment({ payment, organization, user: admin });

            expect(response.status).toBe(200);
            expect(response.body.providerPaymentId).toBe(intent.stripeIntentId);
        });

        test('the payer does not receive the id of their own payment', async () => {
            const organization = await new OrganizationFactory({}).create();
            const payer = await new UserFactory({ organization }).create();
            const { payment } = await createMolliePayment(
                organization,
                await createBalanceItemFor(organization, payer),
            );

            const response = await getPayment({ payment, organization, user: payer });

            expect(response.status).toBe(200);
            expect(response.body.id).toBe(payment.id);
            expect(response.body.providerPaymentId).toBeNull();
        });

        test('a payer with empty permissions does not receive the id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const payer = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.None }),
            }).create();
            const { payment } = await createMolliePayment(
                organization,
                await createBalanceItemFor(organization, payer),
            );

            const response = await getPayment({ payment, organization, user: payer });

            expect(response.status).toBe(200);
            expect(response.body.providerPaymentId).toBeNull();
        });

        test('a group administrator who can read the payment does not receive the id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, group }).create();

            const resources = new Map([
                [
                    PermissionsResourceType.Groups,
                    new Map([
                        [group.id, ResourcePermissions.create({ level: PermissionLevel.Write })],
                    ]),
                ],
            ]);
            const groupAdmin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.None, resources }),
            }).create();

            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                registrationId: registration.id,
                amount: 1,
                unitPrice: 10_00,
            }).create();
            const { payment } = await createMolliePayment(organization, balanceItem);

            const response = await getPayment({ payment, organization, user: groupAdmin });

            expect(response.status).toBe(200);
            expect(response.body.id).toBe(payment.id);
            expect(response.body.providerPaymentId).toBeNull();
        });

        test('an administrator of the paying organization does not receive the id', async () => {
            TestUtils.setEnvironment('userMode', 'platform');

            const organization = await new OrganizationFactory({}).create();
            const payingOrganization = await new OrganizationFactory({}).create();
            const payingAdmin = await new UserFactory({
                organization: payingOrganization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                payingOrganizationId: payingOrganization.id,
                amount: 1,
                unitPrice: 10_00,
            }).create();
            const { payment } = await createMolliePayment(organization, balanceItem);

            const response = await getPayment({
                payment,
                organization: payingOrganization,
                user: payingAdmin,
            });

            expect(response.status).toBe(200);
            expect(response.body.id).toBe(payment.id);
            expect(response.body.providerPaymentId).toBeNull();
        });

        test('a transfer and a Stripe payment without a stored payment intent have no id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFinanceUser(organization);
            const payer = await new UserFactory({ organization }).create();

            const transfer = await createPayment({
                organization,
                balanceItem: await createBalanceItemFor(organization, payer),
                method: PaymentMethod.Transfer,
                provider: null,
            });
            const stripeWithoutIntent = await createPayment({
                organization,
                balanceItem: await createBalanceItemFor(organization, payer),
                method: PaymentMethod.CreditCard,
                provider: PaymentProvider.Stripe,
            });

            for (const payment of [transfer, stripeWithoutIntent]) {
                const response = await getPayment({ payment, organization, user: admin });

                expect(response.status).toBe(200);
                expect(response.body.providerPaymentId).toBeNull();
            }
        });
    });
});
