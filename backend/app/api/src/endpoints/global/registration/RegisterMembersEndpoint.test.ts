import type { IncomingMessage } from 'node:http';
import { PatchMap } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/node-endpoints';
import { EmailMocker } from '@stamhoofd/email';
import type {
    MemberWithUsersRegistrationsAndGroups,
    Organization,
    RegistrationPeriod,
    Token,
} from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemFactory,
    EventFactory,
    Group,
    GroupFactory,
    Member,
    MemberFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    Payment,
    Registration,
    RegistrationFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    StockReservation,
    TranslatedString,
    GroupPrice,
    BalanceItemCartItem,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    BooleanStatus,
    Company,
    EventMeta,
    GroupOption,
    GroupOptionMenu,
    IDRegisterCart,
    IDRegisterCheckout,
    IDRegisterItem,
    OrganizationPackages,
    NamedObject,
    PaymentCustomer,
    PaymentMethod,
    Permissions,
    ReduceablePrice,
    RegisterItemOption,
    ResourcePermissions,
    GroupType,
    STPackageStatus,
    STPackageType,
    UitpasNumberDetails,
    UitpasSocialTariff,
    UitpasSocialTariffStatus,
    UserPermissions,
    Version,
} from '@stamhoofd/structures';
import { IDDeleteRegisterItem } from '@stamhoofd/structures/members/checkout/DeleteRegisterItem.js';
import { QueueHandler } from '@stamhoofd/queues';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { assertBalances } from '../../../../tests/assertions/assertBalances.js';
import { withApplicationMetrics } from '../../../../tests/helpers/collectApplicationMetrics.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initAdmin, initPermissionRole, initUitpasApi } from '../../../../tests/init/index.js';
import { initPayconiq } from '../../../../tests/init/initPayconiq.js';
import { Context } from '../../../helpers/Context.js';
import { BalanceItemService } from '../../../services/BalanceItemService.js';
import { GroupService } from '../../../services/GroupService.js';
import { PaymentService } from '../../../services/PaymentService.js';
import { RegistrationService } from '../../../services/RegistrationService.js';
import { RegisterMembersEndpoint } from './RegisterMembersEndpoint.js';
import { SessionService } from '../../../services/SessionService.js';

const baseUrl = `/v${Version}/members/register`;

describe('Endpoint.RegisterMembers', () => {
    // #region global
    const endpoint = new RegisterMembersEndpoint();
    let period: RegistrationPeriod;
    let previousPeriod: RegistrationPeriod;
    let defaultPermissionLevel = PermissionLevel.None;
    let defaultLinkMembersToUser = true;
    const buildRequest = (organization: Organization, token: Token, body: IDRegisterCheckout) => {
        const request = Request.buildJson('POST', baseUrl, organization.getApiHost(), body);
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return request;
    };
    const post = async (body: IDRegisterCheckout, organization: Organization, token: Token) => {
        return await testServer.test(endpoint, buildRequest(organization, token, body));
    };

    beforeAll(async () => {
        previousPeriod = await new RegistrationPeriodFactory({
            startDate: new Date(2022, 0, 1),
            endDate: new Date(2022, 11, 31),
            locked: true,
        }).create();

        period = await new RegistrationPeriodFactory({
            startDate: new Date(2023, 0, 1),
            endDate: new Date(2030, 11, 31),
            previousPeriodId: previousPeriod.id,
        }).create();
    });

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterEach(() => {
        vitest.restoreAllMocks();
        vitest.useRealTimers();
    });

    /**
     * Lets the first call to createPayment wait until the returned release function is called.
     */
    function holdFirstPayment() {
        const createPayment = PaymentService.createPayment.bind(PaymentService);
        let startedPayment!: () => void;
        const started = new Promise<void>((resolve) => {
            startedPayment = resolve;
        });
        let release!: () => void;
        const released = new Promise<void>((resolve) => {
            release = resolve;
        });
        vitest.spyOn(PaymentService, 'createPayment').mockImplementationOnce(async (...args) => {
            startedPayment();
            await released;
            return await createPayment(...args);
        });
        return { started, release };
    }

    /**
     * Fails with a clear error instead of a test timeout when a request is waiting for another one.
     */
    async function withinSeconds<T>(promise: Promise<T>, seconds = 3): Promise<T> {
        let timeout: NodeJS.Timeout | undefined;
        try {
            return await Promise.race([
                promise,
                new Promise<never>((_, reject) => {
                    timeout = setTimeout(
                        () => reject(new Error('Request did not finish in time')),
                        seconds * 1000,
                    );
                }),
            ]);
        } finally {
            clearTimeout(timeout);
        }
    }

    const initOrganization = async (registrationPeriod: RegistrationPeriod = period) => {
        const organization = await new OrganizationFactory({ period: registrationPeriod }).create();

        const organizationRegistrationPeriod = await new OrganizationRegistrationPeriodFactory({
            organization,
            period: registrationPeriod,
        }).create();
        if (registrationPeriod !== previousPeriod) {
            await new OrganizationRegistrationPeriodFactory({
                organization,
                period: previousPeriod,
            }).create();
        }

        return { organization, organizationRegistrationPeriod };
    };

    async function initData({
        registrationPeriod = period,
        otherMemberAmount = 0,
        groupPermissionLevel = PermissionLevel.None,
        memberPermissionLevel = PermissionLevel.None,
        permissionLevel = defaultPermissionLevel,
        linkMembersToUser = defaultLinkMembersToUser,
    }: {
        registrationPeriod?: RegistrationPeriod;
        otherMemberAmount?: number;
        memberPermissionLevel?: PermissionLevel;
        groupPermissionLevel?: PermissionLevel;
        permissionLevel?: PermissionLevel;
        linkMembersToUser?: boolean;
    } = {}) {
        const { organization, organizationRegistrationPeriod } =
            await initOrganization(registrationPeriod);

        const user = await new UserFactory({
            organization,
            permissions:
                permissionLevel !== PermissionLevel.None
                    ? Permissions.create({
                          level: permissionLevel,
                      })
                    : null,
        }).create();

        const token = await SessionService.createSession(user);

        const member = await new MemberFactory({
            organization,
            user: linkMembersToUser ? user : undefined,
        }).create();

        const otherMembers: MemberWithUsersRegistrationsAndGroups[] = [];

        for (let i = 0; i < otherMemberAmount; i++) {
            otherMembers.push(
                await new MemberFactory({
                    organization,
                    user: linkMembersToUser ? user : undefined,
                }).create(),
            );
        }

        if (
            !linkMembersToUser &&
            (permissionLevel !== PermissionLevel.None || memberPermissionLevel !== null)
        ) {
            // Give write permission to the member by registering them for another group
            const genericGroup = await new GroupFactory({
                organization,
                price: 0,
            }).create();

            await new RegistrationFactory({
                member,
                group: genericGroup,
                groupPrice: genericGroup.settings.prices[0],
            }).create();

            if (memberPermissionLevel !== PermissionLevel.None) {
                // Grant permissions to this genericGroup
                user.permissions = user.permissions ?? UserPermissions.create({});
                let org =
                    user.permissions.organizationPermissions.get(organization.id) ??
                    Permissions.create({});
                const p = Permissions.patch({});
                p.resources.set(
                    PermissionsResourceType.Groups,
                    new PatchMap([
                        [
                            genericGroup.id,
                            ResourcePermissions.patch({
                                level: memberPermissionLevel,
                            }),
                        ],
                    ]),
                );
                org = org.patch(p);
                user.permissions.organizationPermissions.set(organization.id, org);

                // Save
                await user.save();
            }
        }

        const group = await new GroupFactory({
            organization,
            price: 25_0000,
            reducedPrice: 12_5000,
            stock: 500,
        }).create();

        if (groupPermissionLevel !== PermissionLevel.None) {
            // Grant permissions to this genericGroup
            user.permissions = user.permissions ?? UserPermissions.create({});
            let org =
                user.permissions.organizationPermissions.get(organization.id) ??
                Permissions.create({});
            const p = Permissions.patch({});
            p.resources.set(
                PermissionsResourceType.Groups,
                new PatchMap([
                    [
                        group.id,
                        ResourcePermissions.patch({
                            level: groupPermissionLevel,
                        }),
                    ],
                ]),
            );
            org = org.patch(p);
            user.permissions.organizationPermissions.set(organization.id, org);

            // Save
            await user.save();
        }

        const groupPrice = group.settings.prices[0];

        return {
            organization,
            organizationRegistrationPeriod,
            user,
            token,
            member,
            otherMembers,
            group,
            groupPrice,
        };
    }

    describe('Register as member', () => {
        beforeEach(() => {
            defaultPermissionLevel = PermissionLevel.None;
            defaultLinkMembersToUser = true;
        });

        describe('Prices that are restricted to groups', () => {
            async function initRestrictedPrice() {
                const { organization, token, member } = await initData();
                const requiredGroup = await new GroupFactory({ organization }).create();
                const eventGroup = await new GroupFactory({
                    organization,
                    type: GroupType.EventRegistration,
                    price: 10_0000,
                }).create();
                await new EventFactory({ organization, group: eventGroup }).create();

                const groupPrice = eventGroup.settings.prices[0];
                groupPrice.groups = [
                    NamedObject.create({
                        id: requiredGroup.id,
                        name: requiredGroup.settings.name.toString(),
                    }),
                ];
                await eventGroup.save();

                const createBody = (
                    options: {
                        asOrganizationId?: string;
                        replaceRegistrationIds?: string[];
                        totalPrice?: number;
                    } = {},
                ) =>
                    IDRegisterCheckout.create({
                        cart: IDRegisterCart.create({
                            items: [
                                IDRegisterItem.create({
                                    id: uuidv4(),
                                    replaceRegistrationIds: options.replaceRegistrationIds ?? [],
                                    options: [],
                                    groupPrice,
                                    organizationId: organization.id,
                                    groupId: eventGroup.id,
                                    memberId: member.id,
                                }),
                            ],
                            balanceItems: [],
                            deleteRegistrations: [],
                        }),
                        administrationFee: 0,
                        freeContribution: 0,
                        paymentMethod: PaymentMethod.PointOfSale,
                        totalPrice: options.totalPrice ?? groupPrice.price.price,
                        asOrganizationId: options.asOrganizationId ?? null,
                        customer: null,
                    });

                return {
                    organization,
                    token,
                    member,
                    requiredGroup,
                    eventGroup,
                    groupPrice,
                    createBody,
                };
            }

            test('Cannot use the price without a registration in a required group', async () => {
                const { organization, token, createBody } = await initRestrictedPrice();

                await expect(post(createBody(), organization, token)).rejects.toThrow(
                    STExpect.errorWithCode('invalid_price'),
                );
            });

            test('Cannot use the price by leaving out its groups', async () => {
                const { organization, token, createBody } = await initRestrictedPrice();
                const body = createBody();
                body.cart.items[0].groupPrice = body.cart.items[0].groupPrice.clone();
                body.cart.items[0].groupPrice.groups = null;

                await expect(post(body, organization, token)).rejects.toThrow(
                    STExpect.errorWithCode('invalid_price'),
                );
            });

            test('Cannot register without choosing a price', async () => {
                // Admins would get a default price
                defaultPermissionLevel = PermissionLevel.Full;
                const { organization, token, createBody } = await initRestrictedPrice();
                const body = createBody({ asOrganizationId: organization.id });
                body.cart.items[0].groupPrice = GroupPrice.create({ id: '' });

                await expect(post(body, organization, token)).rejects.toThrow(
                    STExpect.simpleError({
                        code: 'product_unavailable',
                        message: 'Missing group price',
                    }),
                );
            });

            test('Can use the price when registering for a required group in the same cart', async () => {
                const { organization, token, member, requiredGroup, groupPrice, createBody } =
                    await initRestrictedPrice();
                const requiredGroupPrice = requiredGroup.settings.prices[0];
                const body = createBody({
                    totalPrice: groupPrice.price.price + requiredGroupPrice.price.price,
                });
                body.cart.items.push(
                    IDRegisterItem.create({
                        id: uuidv4(),
                        replaceRegistrationIds: [],
                        options: [],
                        groupPrice: requiredGroupPrice,
                        organizationId: organization.id,
                        groupId: requiredGroup.id,
                        memberId: member.id,
                    }),
                );

                const response = await post(body, organization, token);
                expect(response.body.registrations).toHaveLength(2);
            });

            test('Can use the price with a registration in a required group', async () => {
                const { organization, token, member, requiredGroup, eventGroup, createBody } =
                    await initRestrictedPrice();
                await new RegistrationFactory({ member, group: requiredGroup }).create();

                const response = await post(createBody(), organization, token);
                expect(response.body.registrations).toMatchObject([
                    { memberId: member.id, groupId: eventGroup.id },
                ]);
            });

            test('Cannot use the price after the member was unregistered from the required group', async () => {
                const { organization, token, member, requiredGroup, createBody } =
                    await initRestrictedPrice();
                await new RegistrationFactory({
                    member,
                    group: requiredGroup,
                    deactivatedAt: new Date(),
                }).create();

                await expect(post(createBody(), organization, token)).rejects.toThrow(
                    STExpect.errorWithCode('invalid_price'),
                );
            });

            test('Admins can use and edit the price without a registration in a required group', async () => {
                defaultPermissionLevel = PermissionLevel.Full;
                const { organization, token, createBody } = await initRestrictedPrice();

                const response = await post(
                    createBody({ asOrganizationId: organization.id }),
                    organization,
                    token,
                );
                expect(response.body.registrations).toHaveLength(1);

                const edited = await post(
                    createBody({
                        asOrganizationId: organization.id,
                        replaceRegistrationIds: [response.body.registrations[0].id],
                        totalPrice: 0,
                    }),
                    organization,
                    token,
                );
                expect(edited.body.registrations).toHaveLength(1);
            });
        });

        test('Should fail if demo limit reached', async () => {
            TestUtils.setEnvironment('userMode', 'organization');

            const { member, group, groupPrice, organization, token, otherMembers } = await initData(
                { otherMemberAmount: 10 },
            );

            organization.meta.packages = OrganizationPackages.create({
                packages: new Map([
                    [
                        STPackageType.TrialMembers,
                        STPackageStatus.create({
                            startDate: new Date(),
                        }),
                    ],
                ]),
            });

            for (const member of otherMembers) {
                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 25_0000,
                    customer: null,
                });

                await post(body, organization, token);
            }

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });
            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'too_many_emails_period' }),
            );

            expect(await EmailMocker.transactional.getSucceededEmails()).toEqual([
                expect.objectContaining({
                    to: '"Stamhoofd" <webmaster@stamhoofd.be>',
                    from: '"Ravot" <webmaster@stamhoofd.be>',
                    subject: '[Limiet] Limiet bereikt voor aantal inschrijvingen',
                }),
            ]);
        });

        test('Should pay a balance item that is due soon (dueAt in the near future)', async () => {
            const { member, user, organization, token } = await initData();

            // Items that are due within 7 days are part of the outstanding balance, so a member
            // can pay them before their due date.
            const dueAt = new Date(new Date().getTime() + 3 * 24 * 60 * 60 * 1000);

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                type: BalanceItemType.Registration,
                amount: 10,
                unitPrice: 200,
                dueAt,
                status: BalanceItemStatus.Due,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [
                        BalanceItemCartItem.create({
                            item: balanceItem1.getStructure(),
                            price: 2000,
                        }),
                    ],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 2000,
                customer: null,
            });

            const response = await post(body, organization, token);

            // The member really has to pay it: it must be part of the payment
            expect(response.body.payment).not.toBeNull();
            expect(response.body.payment!.price).toBe(2000);

            // Point of sale isn't paid right away, but the amount is pending in the payment
            await balanceItem1.refresh();
            expect(balanceItem1.pricePending).toBe(2000);
        });

        test('Should fail if balance item deleted', async () => {
            const { member, user, organization, token } = await initData();

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                payingOrganizationId: organization.id,
                type: BalanceItemType.Registration,
                amount: 10,
                unitPrice: 200,
            }).create();

            const cartItem = BalanceItemCartItem.create({
                item: balanceItem1.getStructure(),
                price: 2000,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [cartItem],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 2000,
                customer: null,
            });

            await balanceItem1.delete();

            await expect(post(body, organization, token)).rejects.toThrow(
                'Oeps, één of meerdere openstaande bedragen in jouw winkelmandje zijn aangepast',
            );
        });

        test('Should fail if balance item price difference', async () => {
            const { member, user, organization, token } = await initData();

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                payingOrganizationId: organization.id,
                type: BalanceItemType.Registration,
                amount: 10,
                unitPrice: 200,
            }).create();

            const cartItem = BalanceItemCartItem.create({
                item: balanceItem1.getStructure(),
                price: 3000, // too much
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [cartItem],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'changed_price' }),
            );
        });

        test('Should fail if balance item belongs to another member', async () => {
            const { member, user, organization, token } = await initData();
            const otherUser = await new UserFactory({ organization }).create();
            const otherMember = await new MemberFactory({ organization, user: otherUser }).create();

            const ownItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                type: BalanceItemType.Registration,
                amount: 1,
                unitPrice: 2000,
            }).create();

            // Credit of another member in the same organization
            const otherItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: otherMember.id,
                userId: otherUser.id,
                type: BalanceItemType.Other,
                amount: 1,
                unitPrice: -1000,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [
                        BalanceItemCartItem.create({
                            item: ownItem.getStructure(),
                            price: 2000,
                        }),
                        BalanceItemCartItem.create({
                            item: otherItem.getStructure(),
                            price: -1000,
                        }),
                    ],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 1000,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_data' }),
            );

            await otherItem.refresh();
            expect(otherItem.pricePending).toBe(0);
            expect(otherItem.pricePaid).toBe(0);
        });

        test('Should fail if has no write access for member', async () => {
            // #region arrange
            const { organization, group, groupPrice, token } = await initData();
            const { member: member2 } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member2.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });
            // #endregion

            // #region act and assert
            await expect(post(body, organization, token)).rejects.toThrow('Member not found');
            // #endregion
        });

        test('Should fail if empty cart', async () => {
            // #region arrange
            const { member, user, organization, token } = await initData();

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                payingOrganizationId: organization.id,
                type: BalanceItemType.Registration,
                amount: 10,
                unitPrice: 200,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 4500,
                customer: null,
            });
            // #endregion

            // #region act and assert
            await balanceItem1.delete();

            await expect(post(body, organization, token)).rejects.toThrow(
                'Oeps, jouw mandje is leeg.',
            );
            // #endregion
        });

        test('Should fail if price changed', async () => {
            const { member, group, groupPrice, organization, token } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: groupPrice.price.price + 500, // too much
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'changed_price' }),
            );
        });

        test('Should fail if member is already registered', async () => {
            const { organization, group, groupPrice, token, member } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });

            // register first time
            await post(body, organization, token);

            // second time should fail
            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'already_registered' }),
            );
        });

        test('Sets the registration period relation on created balance items', async () => {
            const { organization, group, groupPrice, token, member } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);

            const registrationId = response.body.registrations[0].id;
            const balanceItems = await BalanceItem.where({ registrationId });
            expect(balanceItems.length).toBeGreaterThan(0);

            for (const balanceItem of balanceItems) {
                const relation = balanceItem.relations.get(
                    BalanceItemRelationType.RegistrationPeriod,
                );
                expect(relation).toBeDefined();
                expect(relation?.id).toBe(period.id);
                expect(relation?.name.toString()).toBe(period.getBaseStructure().name);
            }
        });

        test('Should fail if duplicate registration in cart', async () => {
            const { organization, group, groupPrice, token, member } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 5000,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleErrors([
                    { code: 'duplicate_register_item' },
                    { code: 'duplicate_register_item' },
                ]),
            );
        });

        test('Should fail if invalid payment', async () => {
            // #region arrange
            const { organization, group, groupPrice, token, member } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.CreditCard,
                totalPrice: 25_0000,
                customer: null,
            });
            // #endregion

            // #region act and assert
            await expect(post(body, organization, token)).rejects.toThrow(
                'Oeps, je hebt geen geldige betaalmethode geselecteerd',
            );
            // #endregion
        });

        test('Should fail if no redirect url for online payment', async () => {
            // #region arrange
            const { organization, group, groupPrice, token, member } = await initData();
            organization.meta.registrationPaymentConfiguration.paymentMethods.push(
                PaymentMethod.Bancontact,
            );
            await organization.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.Bancontact,
                totalPrice: 25_0000,
                cancelUrl: new URL('https://www.stamhoofd.be'),
                customer: null,
            });
            // #endregion

            // #region act and assert
            await expect(post(body, organization, token)).rejects.toThrow(
                'redirectUrl or cancelUrl is missing',
            );
            // #endregion
        });

        test('Should fail if no cancel url for online payment', async () => {
            const { organization, group, groupPrice, token, member } = await initData();
            organization.meta.registrationPaymentConfiguration.paymentMethods.push(
                PaymentMethod.Bancontact,
            );
            await organization.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.Bancontact,
                totalPrice: 25_0000,
                redirectUrl: new URL('https://www.stamhoofd.be'),
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                'redirectUrl or cancelUrl is missing',
            );
        });

        test('Should not reserve for point of sale payment method if group has max members', async () => {
            const { organization, group, groupPrice, token, member } = await initData();
            group.settings.maxMembers = 5;
            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);

            const updatedRegistration = (await Registration.getByID(
                response.body.registrations[0].id,
            ))!;
            expect(updatedRegistration.registeredAt).not.toBeNull();
            expect(updatedRegistration.reservedUntil).toBeNull();

            // Check if response is up-to-date (if it fails here, data storage is okay, but returned API response is not up-to-date)
            expect(response.body.registrations[0].registeredAt).not.toBeNull();
            expect(response.body.registrations[0].reservedUntil).toBeNull();
        });

        test('Should reuse recently deactivated registration if it has zero balance', async () => {
            const { organization, group, groupPrice, token, member } = await initData();
            const firstRegistration = await new RegistrationFactory({
                member,
                group: group,
                groupPrice: group.settings.prices[0],
                deactivatedAt: new Date(new Date().getTime() - 1 * 24 * 60 * 60 * 1000), // 1 day ago
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.registrations[0].id).toEqual(firstRegistration.id);
        });

        test('Should not reuse existing registration if it is older than 7 days', async () => {
            const { organization, group, groupPrice, token, member } = await initData();

            const firstRegistration = await new RegistrationFactory({
                member,
                group: group,
                groupPrice: group.settings.prices[0],
                deactivatedAt: new Date(new Date().getTime() - 8 * 24 * 60 * 60 * 1000), // 8 days ago
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.registrations[0].id).not.toEqual(firstRegistration.id);
        });

        test('Should not reuse existing registration if has a non-zero balance', async () => {
            const { organization, group, groupPrice, token, member, user } = await initData();
            const firstRegistration = await new RegistrationFactory({
                member,
                group,
                groupPrice: group.settings.prices[0],
                deactivatedAt: new Date(new Date().getTime() - 1 * 24 * 60 * 60 * 1000), // 1 day ago
            }).create();

            // Create a balance item for the first registration
            const item = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                type: BalanceItemType.Registration,
                amount: 1,
                unitPrice: group.settings.prices[0].price.price,
                registrationId: firstRegistration.id,
            }).create();

            // Update outstanding cache
            // await BalanceItem.updateOutstanding([item]);

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.registrations[0].id).not.toEqual(firstRegistration.id);
        });

        test('Should update registered members', async () => {
            // #region arrange
            const { member, group, groupPrice, organization, token } = await initData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });
            // #endregion

            // act
            const response = await post(body, organization, token);

            // assert
            expect(response.body).toBeDefined();
            expect(response.body.registrations.length).toBe(1);

            const updatedGroup = await Group.getByID(group.id);
            expect(updatedGroup!.settings.registeredMembers).toBe(1);
            expect(updatedGroup!.settings.reservedMembers).toBe(0);
        });

        test('Cannot register in locked period', async () => {
            const { member, group, groupPrice, organization, token } = await initData({
                registrationPeriod: previousPeriod,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('locked_period'),
            );
        });

        test('Should set reserved members when using online payments', async () => {
            const { member, organization, token } = await initData();
            await initPayconiq({ organization });

            const group2 = await new GroupFactory({
                organization,
                price: 1500,
                stock: 4,
                maxMembers: 1,
            }).create();

            const groupPrice2 = group2.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            groupPrice: groupPrice2,
                            organizationId: organization.id,
                            groupId: group2.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                paymentMethod: PaymentMethod.Payconiq,
                redirectUrl: new URL('https://www.example.com'),
                cancelUrl: new URL('https://www.example.com'),
                totalPrice: 1500,
            });

            const response = await post(body, organization, token);

            expect(response.body).toBeDefined();
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);

            expect(response.body.registrations[0]).toMatchObject({
                registeredAt: null,
                deactivatedAt: null,
                reservedUntil: expect.any(Date),
            });

            await group2.refresh();
            expect(group2.settings.registeredMembers).toBe(0);
            expect(group2.settings.reservedMembers).toBe(1);
        });

        test('Register for group with trial should set trial period', async () => {
            // #region arrange
            const date = new Date('2023-05-14');
            vitest.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] }).setSystemTime(date);

            try {
                const { member, group, groupPrice, organization, token } = await initData();
                group.settings.trialDays = 5;
                await group.save();

                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice: groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                                trial: true,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 0,
                    customer: null,
                });
                // #endregion

                // act
                const response = await post(body, organization, token);

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.registrations.length).toBe(1);
                // Nothing is due during a trial, but the registration should still be activated
                // (marked valid) so it is visible in the registration lists and member portal.
                expect(response.body.registrations[0]).toMatchObject({
                    registeredAt: expect.any(Date),
                    deactivatedAt: null,
                });
                const dbRegistration = await Registration.getByID(
                    response.body.registrations[0].id,
                );
                expect(dbRegistration?.registeredAt).not.toBeNull();
                expect(dbRegistration?.deactivatedAt).toBeNull();
                const trialUntil = response.body.registrations[0].trialUntil;
                expect(trialUntil).not.toBeNull();
                // 2023-05-14
                expect(trialUntil!.getFullYear()).toBe(2023);
                expect(trialUntil!.getMonth()).toBe(4);
                expect(trialUntil!.getDate()).toBe(19);

                // Nothing is paid during the trial, but the balance item should be due (not hidden)
                // so it is still billed once the trial ends.
                const balanceItems = await BalanceItem.where({
                    registrationId: dbRegistration!.id,
                });
                expect(balanceItems.length).toBe(1);
                expect(balanceItems[0]).toMatchObject({
                    status: BalanceItemStatus.Due,
                    dueAt: dbRegistration!.trialUntil,
                    pricePaid: 0,
                });
            } finally {
                vitest.useRealTimers();
            }
        }, 20_00000);

        test('A trial registration is activated immediately, while a paid registration in the same cart waits for the online payment', async () => {
            // #region arrange
            const { member, group, groupPrice, organization, token } = await initData();
            await initPayconiq({ organization });

            // The trial group also limits its members, so a reservedUntil is set and has to be cleared again
            group.settings.trialDays = 5;
            group.settings.maxMembers = 1;
            await group.save();

            const paidGroup = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 1,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                            trial: true,
                        }),
                        IDRegisterItem.create({
                            id: uuidv4(),
                            groupPrice: paidGroup.settings.prices[0],
                            organizationId: organization.id,
                            groupId: paidGroup.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                paymentMethod: PaymentMethod.Payconiq,
                redirectUrl: new URL('https://www.example.com'),
                cancelUrl: new URL('https://www.example.com'),
                // Only the non-trial registration has to be paid now
                totalPrice: 1500,
            });
            // #endregion

            // act
            const response = await post(body, organization, token);

            // assert
            expect(response.body.registrations.length).toBe(2);
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);

            // The trial is free, so it is activated right away and its reservation is released
            const trialRegistration = response.body.registrations.find(
                (r) => r.group.id === group.id,
            )!;
            expect(trialRegistration).toMatchObject({
                registeredAt: expect.any(Date),
                deactivatedAt: null,
                reservedUntil: null,
                trialUntil: expect.any(Date),
            });

            const trialBalanceItems = await BalanceItem.where({
                registrationId: trialRegistration.id,
            });
            expect(trialBalanceItems.length).toBe(1);
            expect(trialBalanceItems[0]).toMatchObject({
                status: BalanceItemStatus.Due,
                pricePaid: 0,
            });

            // The paid registration is not activated: it still waits for the online payment
            const paidRegistration = response.body.registrations.find(
                (r) => r.group.id === paidGroup.id,
            )!;
            expect(paidRegistration).toMatchObject({
                registeredAt: null,
                deactivatedAt: null,
                reservedUntil: expect.any(Date),
            });

            await group.refresh();
            expect(group.settings.registeredMembers).toBe(1);
            expect(group.settings.reservedMembers).toBe(0);

            await paidGroup.refresh();
            expect(paidGroup.settings.registeredMembers).toBe(0);
            expect(paidGroup.settings.reservedMembers).toBe(1);
        });

        test('Should update group stock reservations', async () => {
            // #region arrange
            const { organization, group, groupPrice, token, member } = await initData();
            groupPrice.stock = 5;
            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
            });
            // #endregion

            // #region act and assert
            expect(group?.stockReservations.length).toBe(0);

            await post(body, organization, token);

            const updatedGroup = await Group.getByID(group.id);
            expect(updatedGroup?.stockReservations.length).toBe(1);
            // #endregion
        });

        test('Should fail if group price stock sold out', async () => {
            // #region arrange
            const { organization, group, groupPrice, token, member, otherMembers } = await initData(
                {
                    permissionLevel: PermissionLevel.Read,
                    otherMemberAmount: 3,
                },
            );
            groupPrice.stock = 2;
            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                        ...otherMembers.map((m) =>
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: m.id,
                            }),
                        ),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 7500,
                customer: null,
            });
            // #endregion

            // #region act and assert
            expect(group?.stockReservations.length).toBe(0);

            await expect(post(body, organization, token)).rejects.toThrow('Maximum reached');
            // #endregion
        });

        test('Should fail if option stock sold out', async () => {
            // #region arrange
            const { organization, group, groupPrice, token, member } = await initData();

            const option1 = GroupOption.create({
                name: 'option 1',
                stock: 4,
                price: ReduceablePrice.create({
                    price: 500,
                    reducedPrice: 300,
                }),
            });

            const option2 = GroupOption.create({
                name: 'option 2',
                stock: 4,
                price: ReduceablePrice.create({
                    price: 300,
                    reducedPrice: 100,
                }),
            });

            const optionMenu = GroupOptionMenu.create({
                name: 'option menu 1',
                multipleChoice: true,
                options: [option1, option2],
            });

            group.settings.optionMenus = [optionMenu];

            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [
                                RegisterItemOption.create({
                                    option: option1,
                                    amount: 2,
                                    optionMenu,
                                }),
                                RegisterItemOption.create({
                                    option: option2,
                                    amount: 5,
                                    optionMenu,
                                }),
                            ],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 5000,
                customer: null,
            });
            // #endregion

            // #region act and assert
            await expect(post(body, organization, token)).rejects.toThrow('Stock empty');
            // #endregion
        });

        test('Should fail if max option exceeded', async () => {
            const { organization, group, groupPrice, token, member } = await initData();

            const option1 = GroupOption.create({
                name: 'option 1',
                stock: 4,
                maximum: 5,
                allowAmount: true,
                price: ReduceablePrice.create({
                    price: 5_0000,
                    reducedPrice: 3_0000,
                }),
            });

            const option2 = GroupOption.create({
                name: 'option 2',
                stock: 5,
                maximum: 2,
                allowAmount: true,
                price: ReduceablePrice.create({
                    price: 3_0000,
                    reducedPrice: 1_0000,
                }),
            });

            const optionMenu = GroupOptionMenu.create({
                name: 'option menu 1',
                multipleChoice: true,
                options: [option1, option2],
            });

            group.settings.optionMenus = [optionMenu];

            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [
                                RegisterItemOption.create({
                                    option: option1,
                                    amount: 2,
                                    optionMenu,
                                }),
                                RegisterItemOption.create({
                                    option: option2,
                                    amount: 5,
                                    optionMenu,
                                }),
                            ],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 50_0000,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                'Option maximum exceeded',
            );
        });

        test('Should not fail if max option not exceeded', async () => {
            const { organization, group, groupPrice, token, member } = await initData();

            const option1 = GroupOption.create({
                name: 'option 1',
                stock: 4,
                maximum: 5,
                allowAmount: true,
                price: ReduceablePrice.create({
                    price: 5_0000,
                    reducedPrice: 3_0000,
                }),
            });

            const option2 = GroupOption.create({
                name: 'option 2',
                stock: 5,
                maximum: 5,
                allowAmount: true,
                price: ReduceablePrice.create({
                    price: 3_0000,
                    reducedPrice: 1_0000,
                }),
            });

            const optionMenu = GroupOptionMenu.create({
                name: 'option menu 1',
                multipleChoice: true,
                options: [option1, option2],
            });

            group.settings.optionMenus = [optionMenu];

            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [
                                RegisterItemOption.create({
                                    option: option1,
                                    amount: 2,
                                    optionMenu,
                                }),
                                RegisterItemOption.create({
                                    option: option2,
                                    amount: 5,
                                    optionMenu,
                                }),
                            ],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 50_0000,
                customer: null,
            });

            const result = await post(body, organization, token);
            expect(result).toBeDefined();
        });

        describe('Uitpas number', () => {
            test('should update social tariff status and throw error if the price changed', async () => {
                // #region arrange
                initUitpasApi();
                const { member, group, groupPrice, organization, token } = await initData();
                member.details.uitpasNumberDetails = UitpasNumberDetails.create({
                    // expired
                    uitpasNumber: '0900000031618',
                    socialTariff: UitpasSocialTariff.create({
                        // but last time checked it was active
                        status: UitpasSocialTariffStatus.Active,
                        updatedAt: new Date(2000, 0, 1),
                        endDate: new Date(2000, 0, 1),
                    }),
                });

                await member.save();

                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    // reduced price
                    totalPrice: 12_5000,
                    customer: null,
                });
                // #endregion

                // act

                // should throw error
                await expect(post(body, organization, token)).rejects.toThrow(
                    STExpect.errorWithCode('changed_price'),
                );

                // should update status
                const updatedMember = await Member.getByID(member.id);
                expect(updatedMember!.details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900000031618',
                );
                expect(updatedMember!.details.uitpasNumberDetails?.socialTariff?.status).toEqual(
                    UitpasSocialTariffStatus.Expired,
                );
                expect(
                    updatedMember!.details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                ).not.toEqual(new Date(2000, 0, 1).getTime());
                expect(
                    updatedMember!.details.uitpasNumberDetails?.socialTariff?.endDate?.getTime(),
                ).not.toEqual(new Date(2000, 0, 1).getTime());
            });

            test('should not update social tariff status if updated less than 1 week ago', async () => {
                // #region arrange
                initUitpasApi();
                const { member, group, groupPrice, organization, token } = await initData();

                const now = new Date();
                const weekInMs = 7 * 24 * 3600 * 1000;
                const oneHourInMs = 3600 * 1000;
                const lessThanAWeekAgo = new Date(now.getTime() - weekInMs + oneHourInMs);

                member.details.uitpasNumberDetails = UitpasNumberDetails.create({
                    // expired
                    uitpasNumber: '0900000031618',
                    socialTariff: UitpasSocialTariff.create({
                        // but last time checked it was active
                        status: UitpasSocialTariffStatus.Active,
                        updatedAt: lessThanAWeekAgo,
                        endDate: new Date(2000, 0, 1),
                    }),
                });

                await member.save();

                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    // reduced price
                    totalPrice: 12_5000,
                    customer: null,
                });
                // #endregion

                // act
                const response = await post(body, organization, token);

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.registrations.length).toBe(1);

                // should not update status
                const updatedMember = await Member.getByID(member.id);
                expect(updatedMember!.details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900000031618',
                );
                expect(updatedMember!.details.uitpasNumberDetails?.socialTariff?.status).toEqual(
                    UitpasSocialTariffStatus.Active,
                );
            });

            test('should not apply reduced price if social tariff status is unknown and uitpas api is unavailable', async () => {
                const mocker = initUitpasApi();
                mocker.forceFailure();

                const { member, group, groupPrice, organization, token } = await initData();
                member.details.uitpasNumberDetails = UitpasNumberDetails.create({
                    // active
                    uitpasNumber: '0900011354829',
                    socialTariff: UitpasSocialTariff.create({
                        // but last time checked it was active
                        status: UitpasSocialTariffStatus.Unknown,
                        updatedAt: new Date(2000, 0, 1),
                        endDate: new Date(2000, 0, 1),
                    }),
                });

                await member.save();

                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    // normal price
                    totalPrice: 25_0000,
                    customer: null,
                });

                // act
                const response = await post(body, organization, token);

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.registrations.length).toBe(1);

                // should not update status
                const updatedMember = await Member.getByID(member.id);
                expect(updatedMember!.details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900011354829',
                );
                expect(updatedMember!.details.uitpasNumberDetails?.socialTariff?.status).toEqual(
                    UitpasSocialTariffStatus.Unknown,
                );
            });

            test('should apply reduced price based on legacy rule if uitpas api is not connected and status is unkown', async () => {
                TestUtils.setEnvironment('UITPAS_API_CLIENT_SECRET', undefined);

                const { member, group, groupPrice, organization, token } = await initData();
                member.details.uitpasNumberDetails = UitpasNumberDetails.create({
                    // active
                    uitpasNumber: '0900011354819', // Second last number is 1, so has social tariffs in legacy mode
                    socialTariff: UitpasSocialTariff.create({
                        // but last time checked it was active
                        status: UitpasSocialTariffStatus.Unknown,
                        updatedAt: new Date(2000, 0, 1),
                        endDate: new Date(2000, 0, 1),
                    }),
                });

                await member.save();

                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    // normal price
                    totalPrice: 12_5000,
                    customer: null,
                });

                // act
                const response = await post(body, organization, token);

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.registrations.length).toBe(1);

                // should not update status
                const updatedMember = await Member.getByID(member.id);
                expect(updatedMember!.details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900011354819',
                );
                expect(updatedMember!.details.uitpasNumberDetails?.socialTariff?.status).toEqual(
                    UitpasSocialTariffStatus.Unknown,
                );
            });

            test('should not apply reduced price based on legacy rule if uitpas api is not connected and status is unkown', async () => {
                TestUtils.setEnvironment('UITPAS_API_CLIENT_SECRET', undefined);

                const { member, group, groupPrice, organization, token } = await initData();
                member.details.uitpasNumberDetails = UitpasNumberDetails.create({
                    // active
                    uitpasNumber: '0900011354829', // Second last number isnot 1, so does not have social tariffs in legacy mode
                    socialTariff: UitpasSocialTariff.create({
                        // but last time checked it was active
                        status: UitpasSocialTariffStatus.Unknown,
                        updatedAt: new Date(2000, 0, 1),
                        endDate: new Date(2000, 0, 1),
                    }),
                });

                await member.save();

                const body = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    // normal price
                    totalPrice: 25_0000,
                    customer: null,
                });

                // act
                const response = await post(body, organization, token);

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.registrations.length).toBe(1);

                // should not update status
                const updatedMember = await Member.getByID(member.id);
                expect(updatedMember!.details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900011354829',
                );
                expect(updatedMember!.details.uitpasNumberDetails?.socialTariff?.status).toEqual(
                    UitpasSocialTariffStatus.Unknown,
                );
            });
        });
    });

    describe('Register for events', () => {
        const defaultAgeGroupId = 'default-age-group-q';

        /**
         * Organization is in period A, which ends within a week. Period B is the next period.
         * The event group lives in period B and requires the default age group.
         */
        async function initEventData({ registerInAgeGroup }: { registerInAgeGroup: boolean }) {
            vitest
                .useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
                .setSystemTime(new Date('2025-12-26T10:00:00Z'));

            const periodA = await new RegistrationPeriodFactory({
                startDate: new Date(2025, 0, 1),
                endDate: new Date(2025, 11, 31),
            }).create();

            const periodB = await new RegistrationPeriodFactory({
                startDate: new Date(2026, 0, 1),
                endDate: new Date(2026, 11, 31),
                previousPeriodId: periodA.id,
            }).create();

            periodA.nextPeriodId = periodB.id;
            await periodA.save();

            const organization = await new OrganizationFactory({ period: periodA }).create();
            await new OrganizationRegistrationPeriodFactory({
                organization,
                period: periodA,
            }).create();
            await new OrganizationRegistrationPeriodFactory({
                organization,
                period: periodB,
            }).create();

            const organizationB = await new OrganizationFactory({ period: periodA }).create();
            await new OrganizationRegistrationPeriodFactory({
                organization: organizationB,
                period: periodA,
            }).create();
            await new OrganizationRegistrationPeriodFactory({
                organization: organizationB,
                period: periodB,
            }).create();

            const user = await new UserFactory({ organization }).create();
            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({ organization, user }).create();

            const ageGroup = await new GroupFactory({
                organization: organizationB,
                period: periodA,
                price: 0,
            }).create();
            ageGroup.defaultAgeGroupId = defaultAgeGroupId;
            await ageGroup.save();

            if (registerInAgeGroup) {
                await new RegistrationFactory({ member, group: ageGroup }).create();
            }

            const eventGroup = await new GroupFactory({
                organization,
                period: periodB,
                type: GroupType.EventRegistration,
                price: 10_0000,
            }).create();

            await new EventFactory({
                organization,
                group: eventGroup,
                meta: EventMeta.create({
                    defaultAgeGroupIds: [defaultAgeGroupId],
                }),
            }).create();

            await eventGroup.refresh();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice: eventGroup.settings.prices[0],
                            organizationId: organization.id,
                            groupId: eventGroup.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 10_0000,
                customer: null,
            });

            return { organization, token, member, eventGroup, body };
        }

        test('Can register for event in next period when registered in required default age group in current period', async () => {
            const { organization, token, member, eventGroup, body } = await initEventData({
                registerInAgeGroup: true,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.registrations[0]).toMatchObject({
                memberId: member.id,
                groupId: eventGroup.id,
            });
        });

        test('Cannot register for event in next period without registration in required default age group', async () => {
            const { organization, token, body } = await initEventData({
                registerInAgeGroup: false,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'not_matching',
                    message: 'Not matching: requireDefaultAgeGroupIds',
                }),
            );
        });
    });

    describe('Register as organization', () => {
        beforeEach(() => {
            defaultPermissionLevel = PermissionLevel.Full;
            defaultLinkMembersToUser = false;
        });

        test('Does not return family members the admin cannot access', async () => {
            const { member, groupPrice, group, organization, token } = await initData({
                permissionLevel: PermissionLevel.None,
                memberPermissionLevel: PermissionLevel.Write,
                groupPermissionLevel: PermissionLevel.Write,
            });

            const familyUser = await new UserFactory({}).create();
            await Member.users.link(member, [familyUser]);
            const sibling = await new MemberFactory({ organization, user: familyUser }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            const response = await post(body, organization, token);
            const returnedIds = response.body.members.members.map((m) => m.id);
            expect(returnedIds).toContain(member.id);
            expect(returnedIds).not.toContain(sibling.id);
        });

        test('[Regression] Pay balance between organizations requires only finance access rights', async () => {
            const { member, organization, token, user } = await initData();
            const role = await initPermissionRole({
                organization,
                accessRights: [AccessRight.OrganizationFinanceDirector],
            });
            const { admin, adminToken } = await initAdmin({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                }),
            });

            const company = Company.create({});
            organization.meta.companies.push(company);
            await organization.save();

            const otherOrganization = await new OrganizationFactory({}).create();

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: otherOrganization.id,
                memberId: null,
                userId: null,
                payingOrganizationId: organization.id,
                type: BalanceItemType.PlatformMembership,
                amount: 10,
                unitPrice: 200,
            }).create();

            const cartItem = BalanceItemCartItem.create({
                item: balanceItem1.getStructure(),
                price: 2000,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [cartItem],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 2000,
                asOrganizationId: organization.id,
                customer: PaymentCustomer.create({
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    company,
                }),
            });

            const response = await post(body, otherOrganization, adminToken);
            expect(response.body.registrations.length).toBe(0);

            await BalanceItemService.flushAll();
            await balanceItem1.refresh();

            expect(balanceItem1).toMatchObject({
                amount: 10,
                unitPrice: 200,
                priceOpen: 0,
                pricePending: 2000,
                pricePaid: 0,
            });
        });

        test('Pay balance between organizations not possible without finance access rights', async () => {
            const { member, user, organization, token } = await initData({
                permissionLevel: PermissionLevel.Write,
            });

            const otherOrganization = await new OrganizationFactory({}).create();

            const company = Company.create({});
            organization.meta.companies.push(company);
            await organization.save();

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: otherOrganization.id,
                memberId: null,
                userId: null,
                payingOrganizationId: organization.id,
                type: BalanceItemType.PlatformMembership,
                amount: 10,
                unitPrice: 200,
            }).create();

            const cartItem = BalanceItemCartItem.create({
                item: balanceItem1.getStructure(),
                price: 2000,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [cartItem],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 2000,
                asOrganizationId: organization.id,
                customer: PaymentCustomer.create({
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    company,
                }),
            });

            await expect(post(body, otherOrganization, token)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'forbidden',
                    message:
                        'No permission to checkout as this organization for a different organization',
                }),
            );
        });

        test('Should reuse recently deactivated registration', async () => {
            const { organization, group, groupPrice, token, member } = await initData();
            group.settings.allowRegistrationsByOrganization = true;
            await group.save();

            const firstRegistration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();

            firstRegistration.deactivatedAt = new Date();
            await firstRegistration.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.registrations[0].id).toEqual(firstRegistration.id);
        });

        test('Cannot pay member balances as organization', async () => {
            const { member, user, organization, token } = await initData();

            const balanceItem1 = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                payingOrganizationId: organization.id,
                type: BalanceItemType.Registration,
                amount: 10,
                unitPrice: 200,
            }).create();

            const cartItem = BalanceItemCartItem.create({
                item: balanceItem1.getStructure(),
                price: 2000,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [cartItem],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 2000,
                asOrganizationId: organization.id,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'cannot_pay_balance_items',
                }),
            );
        });

        test('Paying member balances as organization is refused before registrations are saved', async () => {
            const { member, user, organization, group, groupPrice, token } = await initData();

            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                payingOrganizationId: organization.id,
                type: BalanceItemType.Registration,
                amount: 10,
                unitPrice: 200,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [
                        BalanceItemCartItem.create({
                            item: balanceItem.getStructure(),
                            price: 2000,
                        }),
                    ],
                }),
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 2000,
                asOrganizationId: organization.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('cannot_pay_balance_items'),
            );

            await QueueHandler.awaitAll();
            expect(await Registration.where({ groupId: group.id })).toHaveLength(0);
            expect(await BalanceItem.where({ memberId: member.id })).toHaveLength(1);
        });

        /**
         * Case: you have write permission - but no access to financial data.
         */
        test('Registering members with financial support', async () => {
            const { member, user, groupPrice, group, organization, token } = await initData({
                permissionLevel: PermissionLevel.Write,
            });

            // Set member financial data status
            member.details.requiresFinancialSupport = BooleanStatus.create({ value: true });
            await member.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000, // This is wrong, but the admin should not know that since he/she does not know the actual financial status of the member
                asOrganizationId: organization.id,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);

            // No balance information leaks
            expect(response.body.registrations[0].balances.length).toEqual(0);

            // Check acual charged amount
            const registration = (await Registration.getByID(response.body.registrations[0].id))!;
            expect(registration).toBeDefined();
            expect(registration.discounts).toMatchMap(new Map([]));

            // Check balance has been added
            await assertBalances({ member }, [
                {
                    type: BalanceItemType.Registration,
                    registrationId: registration.id,
                    amount: 1,
                    price: 12_5000,
                    status: BalanceItemStatus.Due,
                    priceOpen: 12_5000,
                    pricePending: 0,
                },
            ]);

            // Check member in response doesn't include sensitive data
            const memberInResponse = response.body.members.members.find((m) => m.id === member.id)!;
            expect(memberInResponse).toBeDefined();
            expect(memberInResponse.details.requiresFinancialSupport).toBe(null);
            const returnedRegistration = memberInResponse.registrations.find(
                (r) => r.id === registration.id,
            )!;
            expect(returnedRegistration).toBeDefined();
            expect(returnedRegistration.balances.length).toBe(0);
        });

        /**
         * Negative test for previous test
         */
        test('Can register a member as full admin', async () => {
            const { member, groupPrice, group, organization, token } = await initData({});

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);

            // Check acual charged amount
            const registration = (await Registration.getByID(response.body.registrations[0].id))!;
            expect(registration).toBeDefined();
            expect(registration.discounts).toMatchMap(new Map([]));

            // Check balance has been added
            await assertBalances({ member }, [
                {
                    type: BalanceItemType.Registration,
                    registrationId: registration.id,
                    amount: 1,
                    price: 25_0000,
                    status: BalanceItemStatus.Due,
                    priceOpen: 25_0000,
                    pricePending: 0,
                },
            ]);

            // Check member in response does include financial data
            const memberInResponse = response.body.members.members.find((m) => m.id === member.id)!;
            expect(memberInResponse).toBeDefined();
            const returnedRegistration = memberInResponse.registrations.find(
                (r) => r.id === registration.id,
            )!;
            expect(returnedRegistration).toBeDefined();
            expect(returnedRegistration.balances.length).not.toBe(0);
        });

        test('[REGRESSION] Cannot register a member in a locked period', async () => {
            const { member, organization, token } = await initData({});
            const group = await new GroupFactory({
                organization,
                price: 25_0000,
                reducedPrice: 12_5000,
                stock: 500,
                period: previousPeriod,
            }).create();
            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('locked_period'),
            );
        });

        test('Can register a member as admin with write permission to new group only', async () => {
            // read permission to existing member, write permission to new group you want to register the member in
            const { member, groupPrice, group, organization, token } = await initData({
                permissionLevel: PermissionLevel.None,
                groupPermissionLevel: PermissionLevel.Write,
                memberPermissionLevel: PermissionLevel.Read,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);

            // No balance information leaks
            expect(response.body.registrations[0].balances.length).toEqual(0);

            // Check acual charged amount
            const registration = (await Registration.getByID(response.body.registrations[0].id))!;
            expect(registration).toBeDefined();
            expect(registration.discounts).toMatchMap(new Map([]));

            // Check balance has been added
            await assertBalances({ member }, [
                {
                    type: BalanceItemType.Registration,
                    registrationId: registration.id,
                    amount: 1,
                    price: 25_0000,
                    status: BalanceItemStatus.Due,
                    priceOpen: 25_0000,
                    pricePending: 0,
                },
            ]);
        });

        test('Cannot register a member with only read permissions', async () => {
            const { member, groupPrice, group, organization, token } = await initData({
                permissionLevel: PermissionLevel.None,
                groupPermissionLevel: PermissionLevel.Read,
                memberPermissionLevel: PermissionLevel.Read,
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            // send request and check occupancy
            await expect(post(body, organization, token)).rejects.toThrow(
                'No permission to register in this group',
            );
        });

        test('Cannot register a member with only read permissions even when having full permissions to the specific member', async () => {
            const { member, groupPrice, group, organization, token } = await initData({
                // No global organization permissions
                permissionLevel: PermissionLevel.None,
                groupPermissionLevel: PermissionLevel.Read, // Only read access to the new group
                memberPermissionLevel: PermissionLevel.Full, // Full access to the member
            });

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization.id,
            });

            // send request and check occupancy
            await expect(post(body, organization, token)).rejects.toThrow(
                'No permission to register in this group',
            );
        });
    });

    describe('Register by other organization', () => {
        beforeEach(() => {
            defaultPermissionLevel = PermissionLevel.Full;
            defaultLinkMembersToUser = false;
        });

        async function initDualData(options?: Parameters<typeof initData>[0]) {
            const base = await initData({ ...options, permissionLevel: PermissionLevel.None });

            base.group.settings.allowRegistrationsByOrganization = true;
            await base.group.save();

            // Give the user permission for a different organization
            const { organization: organization2 } = await initOrganization();
            base.user.permissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [
                        organization2.id,
                        Permissions.create({
                            level: options?.permissionLevel ?? defaultPermissionLevel,
                        }),
                    ],
                ]),
            });
            await base.user.save();

            // Give the user permission to the original member
            const genericGroup = await new GroupFactory({
                organization: organization2,
                price: 0,
            }).create();

            await new RegistrationFactory({
                member: base.member,
                group: genericGroup,
                groupPrice: genericGroup.settings.prices[0],
            }).create();

            return {
                ...base,
                organization2,
            };
        }

        test('Should set paying organization id', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();

            const company = Company.create({
                name: 'test company',
            });

            organization2.meta.companies.push(company);
            await organization2.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: PaymentCustomer.create({
                    company,
                }),
                asOrganizationId: organization2.id,
            });

            const response = await post(body, organization, token);
            expect(response.body.registrations.length).toBe(1);
            expect(response.body.registrations[0].payingOrganizationId).toEqual(organization2.id);
        });

        test('Should fail if not sufficient permissions', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData({ permissionLevel: PermissionLevel.Read });

            const company = Company.create({
                name: 'test company',
            });

            organization2.meta.companies.push(company);
            await organization2.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: PaymentCustomer.create({
                    company,
                }),
                asOrganizationId: organization2.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'forbidden' }),
            );
        });

        test('Should fail if disabled by group', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();

            group.settings.allowRegistrationsByOrganization = false;
            await group.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
                asOrganizationId: organization2.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'as_organization_disabled' }),
            );
        });

        test('Should fail if no customer', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: null,
                asOrganizationId: organization2.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                'customer is required when paying as an organization',
            );
        });

        test('Deleting registrations is not allowed', async () => {
            const { member, group, groupPrice, organization, token, organization2 } =
                await initDualData();

            const registration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 500,
                asOrganizationId: organization2.id,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'forbidden' }),
            );
        });

        test('Should fail if no company on customer', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: PaymentCustomer.create({
                    company: null,
                }),
                asOrganizationId: organization2.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                'customer.company is required',
            );
        });

        test('Should fail if company does not exist on organization', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();

            const c = Company.create({
                name: 'test company A',
            });
            organization2.meta.companies = [c];
            await organization2.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: PaymentCustomer.create({
                    company: Company.create({
                        // different id (important for the test)
                        name: 'test company',
                    }),
                }),
                asOrganizationId: organization2.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                /Cannot set company data/,
            );
        });

        test('Should not fail if using default company on organization', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();
            organization2.meta.companies = [];
            await organization2.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: PaymentCustomer.create({
                    company: organization2.defaultCompanies[0],
                }),
                asOrganizationId: organization2.id,
            });

            const result = await post(body, organization, token);
            expect(result.body.registrations.length).toEqual(1);
        });

        test('Should fail if company exists but is patched on organization', async () => {
            const { organization, group, groupPrice, member, token, organization2 } =
                await initDualData();

            const c = Company.create({
                name: 'test company A',
            });
            organization2.meta.companies = [c];
            await organization2.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                customer: PaymentCustomer.create({
                    company: c.patch({
                        name: 'test company',
                    }),
                }),
                asOrganizationId: organization2.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                /Cannot change company data/,
            );
        });
    });

    describe('Replace registrations', () => {
        beforeEach(() => {
            defaultPermissionLevel = PermissionLevel.Full;
        });

        test('Should update registered members', async () => {
            const {
                organization,
                group: group1,
                groupPrice: groupPrice1,
                token,
                member,
            } = await initData();

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [registration.id],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                asOrganizationId: organization.id,
                customer: null,
            });

            await GroupService.refreshOccupancy(group1);
            expect(group1.settings.registeredMembers).toBe(1);

            // send request and check occupancy
            const response = await post(body, organization, token);

            expect(response.body).toBeDefined();
            expect(response.body.registrations.length).toBe(1);

            const updatedGroup = await Group.getByID(group.id);
            expect(updatedGroup!.settings.registeredMembers).toBe(1);
            expect(updatedGroup!.settings.reservedMembers).toBe(0);

            const updatedGroup1After = await Group.getByID(group1.id);
            // occupancy should go from 1 to 0 because the registration should be replaced
            expect(updatedGroup1After!.settings.registeredMembers).toBe(0);
            expect(updatedGroup1After!.settings.reservedMembers).toBe(0);
        });

        test('[REGRESSION] Cannot replace registrations of locked periods', async () => {
            const { member, group, groupPrice, organization, token } = await initData();

            const group1 = await new GroupFactory({
                organization,
                price: 25_0000,
                reducedPrice: 12_5000,
                stock: 500,
                period: previousPeriod,
            }).create();
            const groupPrice1 = group1.settings.prices[0];

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [registration.id],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                asOrganizationId: organization.id,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('locked_period'),
            );
        });

        test('When replacing a registration, we should keep the original paying organization id', async () => {
            const {
                organization,
                group: group1,
                groupPrice: groupPrice1,
                token,
                member,
                user,
            } = await initData();

            group1.settings.allowRegistrationsByOrganization = true;
            await group1.save();
            const { organization: organization2 } = await initOrganization();

            user.permissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [
                        organization2.id,
                        Permissions.create({
                            level: PermissionLevel.Full,
                        }),
                    ],
                    [
                        organization.id,
                        Permissions.create({
                            level: PermissionLevel.Full,
                        }),
                    ],
                ]),
            });

            await user.save();

            const company = Company.create({
                name: 'test company',
            });

            organization2.meta.companies.push(company);
            await organization2.save();

            organization.meta.companies.push(company);
            await organization.save();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice: groupPrice1,
                            organizationId: organization.id,
                            groupId: group1.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 25_0000,
                asOrganizationId: organization2.id,
                customer: PaymentCustomer.create({
                    company,
                }),
            });

            const response1 = await post(body, organization, token);
            const registration = response1.body.registrations[0];
            expect(registration).toBeDefined();

            const group = await new GroupFactory({
                organization,
                price: 30_0000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body2 = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [registration.id],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 30_0000 - 25_0000,
                asOrganizationId: organization.id,
                customer: PaymentCustomer.create({
                    company,
                }),
            });

            const response = await post(body2, organization, token);

            expect(response.body).toBeDefined();
            expect(response.body.registrations.length).toBe(1);

            // the payingOrganizationId should equal the id of the paying organization of the replaced registration
            expect(response.body.registrations[0].payingOrganizationId).toEqual(organization2.id);
        });

        test('Replace registration by registration of other member should fail', async () => {
            // #region arrange
            const {
                organization,
                group: group1,
                groupPrice: groupPrice1,
                token,
                member,
                otherMembers: [member2],
            } = await initData({ otherMemberAmount: 1 });

            const registration = await new RegistrationFactory({
                member: member2,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [registration.id],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 500,
                asOrganizationId: organization.id,
                customer: null,
            });
            // #endregion

            // #region act and assert
            await expect(post(body, organization, token)).rejects.toThrow('Registration not found');
            // #endregion
        });

        test('Move registration should fail via member portal (no asOrganizationId set)', async () => {
            const {
                organization,
                group: group1,
                groupPrice: groupPrice1,
                token,
                member,
            } = await initData({
                permissionLevel: defaultPermissionLevel,
                linkMembersToUser: true,
            });

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [registration.id],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 500,
                customer: null,
            });

            // send request and check occupancy
            await expect(post(body, organization, token)).rejects.toThrow(
                'Not allowed to move registrations',
            );
        });
    });

    describe('Delete registrations', () => {
        beforeEach(() => {
            defaultPermissionLevel = PermissionLevel.Full;
        });

        test('A failing stock update of a deleted registration does not fail the checkout', async () => {
            const { member, group, groupPrice, organization, token } = await initData();
            const registration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();
            const otherGroup = await new GroupFactory({ organization, price: 0 }).create();

            // Freeing the stock of the deleted registration fails
            const unsafeStockUpdate =
                RegistrationService.unsafeStockUpdate.bind(RegistrationService);
            vitest
                .spyOn(RegistrationService, 'unsafeStockUpdate')
                .mockImplementation(async (updated) => {
                    if (updated.id === registration.id) {
                        throw new Error('Stock update failed');
                    }
                    return await unsafeStockUpdate(updated);
                });

            const response = await post(
                IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                groupPrice: otherGroup.settings.prices[0],
                                organizationId: organization.id,
                                groupId: otherGroup.id,
                                memberId: member.id,
                            }),
                        ],
                        deleteRegistrations: [
                            IDDeleteRegisterItem.create({ registrationId: registration.id }),
                        ],
                    }),
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 0,
                    asOrganizationId: organization.id,
                }),
                organization,
                token,
            );

            // The deletion was saved, so the checkout has to finish
            expect(response.body.registrations).toHaveLength(1);
            expect(response.body.registrations[0].registeredAt).not.toBeNull();
            await registration.refresh();
            expect(registration.deactivatedAt).not.toBeNull();
        });

        test('The same registration cannot be deleted by two checkouts at the same time', async () => {
            // The other member is not in the same family, so only the registration lock can refuse the replace
            const { member, otherMembers, group, groupPrice, organization, token } = await initData(
                {
                    otherMemberAmount: 1,
                    linkMembersToUser: false,
                },
            );
            const registration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();
            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 0,
                asOrganizationId: organization.id,
            });

            // Hold the first checkout while it deactivates the registration
            const deactivate = RegistrationService.deactivate.bind(RegistrationService);
            let startedDeactivating!: () => void;
            const deactivating = new Promise<void>((resolve) => {
                startedDeactivating = resolve;
            });
            let release!: () => void;
            const released = new Promise<void>((resolve) => {
                release = resolve;
            });
            vitest
                .spyOn(RegistrationService, 'deactivate')
                .mockImplementationOnce(async (...args) => {
                    startedDeactivating();
                    await released;
                    return await deactivate(...args);
                });

            const first = post(body, organization, token);
            await deactivating;
            try {
                await expect(withinSeconds(post(body, organization, token))).rejects.toThrow(
                    STExpect.errorWithCode('checkout_in_progress'),
                );

                // Replacing the registration in the meantime is refused as well
                const replaceBody = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [registration.id],
                                groupPrice,
                                organizationId: organization.id,
                                groupId: group.id,
                                memberId: otherMembers[0].id,
                            }),
                        ],
                    }),
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 0,
                    asOrganizationId: organization.id,
                });
                await expect(withinSeconds(post(replaceBody, organization, token))).rejects.toThrow(
                    STExpect.errorWithCode('checkout_in_progress'),
                );
            } finally {
                release();
            }
            await first;

            const updatedRegistration = await Registration.getByID(registration.id);
            expect(updatedRegistration!.deactivatedAt).not.toBeNull();
        });

        test('Should update registered members', async () => {
            // #region arrange
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization: organization1,
                token,
            } = await initData();

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group = await new GroupFactory({
                organization: organization1,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization1.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                asOrganizationId: organization1.id,
                customer: null,
            });
            // #endregion

            // #region act and assert

            // update occupancy to be sure occupancy is 1
            await GroupService.refreshOccupancy(group1);
            expect(group1.settings.registeredMembers).toBe(1);

            // send request and check occupancy
            const response = await post(body, organization1, token);

            expect(response.body).toBeDefined();
            expect(response.body.registrations.length).toBe(1);

            const updatedGroup = await Group.getByID(group.id);
            expect(updatedGroup!.settings.registeredMembers).toBe(1);
            expect(updatedGroup!.settings.reservedMembers).toBe(0);

            const updatedGroup1After = await Group.getByID(group1.id);
            // occupancy should go from 1 to 0 because the registration should be deleted
            expect(updatedGroup1After!.settings.registeredMembers).toBe(0);
            expect(updatedGroup1After!.settings.reservedMembers).toBe(0);
            // #endregion
        });

        test('Should throw error if deleting registrations as normal member', async () => {
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization: organization1,
                token,
            } = await initData({
                permissionLevel: PermissionLevel.Full,
                linkMembersToUser: true,
            });
            await initPayconiq({ organization: organization1 });

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group = await new GroupFactory({
                organization: organization1,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization1.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.Payconiq,
                redirectUrl: new URL('https://www.example.com'),
                cancelUrl: new URL('https://www.example.com'),
                totalPrice: 500,
                customer: null,
            });

            await expect(post(body, organization1, token)).rejects.toThrow(
                'Permission denied: you are not allowed to delete registrations',
            );
        });

        test('Should deactivate registration', async () => {
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization,
                token,
            } = await initData();

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                asOrganizationId: organization.id,
                customer: null,
            });

            await post(body, organization, token);

            const updatedRegistration = await Registration.getByID(registration.id);
            expect(updatedRegistration).toBeDefined();
            expect(updatedRegistration!.deactivatedAt).not.toBe(null);
        });

        test('[REGRESSION] Cannot deactivate registrations of locked periods', async () => {
            const { member, organization, token } = await initData();

            const group1 = await new GroupFactory({
                organization,
                price: 25_0000,
                reducedPrice: 12_5000,
                stock: 500,
                period: previousPeriod,
            }).create();
            const groupPrice1 = group1.settings.prices[0];

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                asOrganizationId: organization.id,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('locked_period'),
            );
        });

        test('Should fail if invalid cancelation fee', async () => {
            for (const cancellationFeePercentage of [10001, -1]) {
                const {
                    member,
                    group: group1,
                    groupPrice: groupPrice1,
                    organization,
                    token,
                } = await initData();

                const body1 = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice: groupPrice1,
                                organizationId: organization.id,
                                groupId: group1.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 25_0000,
                    asOrganizationId: organization.id,
                    customer: null,
                });

                const group2 = await new GroupFactory({
                    organization,
                    price: 3000,
                    stock: 5,
                }).create();

                const groupPrice2 = group2.settings.prices[0];

                const firstResponse = await post(body1, organization, token);
                expect(firstResponse).toBeDefined();
                expect(firstResponse.body.registrations.length).toBe(1);
                const registration = firstResponse.body.registrations[0];

                const body2 = IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        items: [
                            IDRegisterItem.create({
                                id: uuidv4(),
                                replaceRegistrationIds: [],
                                options: [],
                                groupPrice: groupPrice2,
                                organizationId: organization.id,
                                groupId: group2.id,
                                memberId: member.id,
                            }),
                        ],
                        balanceItems: [],
                        deleteRegistrations: [
                            IDDeleteRegisterItem.create({
                                registrationId: registration.id,
                                cancellationFeePercentage,
                            }),
                        ],
                    }),
                    administrationFee: 0,
                    freeContribution: 0,
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice:
                        3000 - 2500 + 100 * Math.round((25 * cancellationFeePercentage) / 10000),
                    asOrganizationId: organization.id,
                    customer: null,
                });

                await expect(post(body2, organization, token)).rejects.toThrow(
                    STExpect.simpleError({
                        field: 'deleteRegistrations.cancellationFeePercentage',
                        code: 'invalid_field',
                    }),
                );
            }
        });

        test('Cannot delete registrations via the member portal', async () => {
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization,
                token,
            } = await initData({
                linkMembersToUser: true,
            });

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group2 = await new GroupFactory({
                organization,
                price: 30,
                stock: 5,
            }).create();

            const groupPrice = group2.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group2.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 500,
                customer: null,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                'Permission denied: you are not allowed to delete registrations',
            );
        });

        test('Cannot delete registrations as admin if no write permission to group', async () => {
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization,
                token,
            } = await initData({
                permissionLevel: PermissionLevel.None,
                groupPermissionLevel: PermissionLevel.Read,
                memberPermissionLevel: PermissionLevel.Full,
                linkMembersToUser: false,
            });

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 0,
                customer: null,
                asOrganizationId: organization.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                /No permission to delete this registration/,
            );
        });

        /**
         * userManager does not allow unregistering your own members, even when you have some admin permissions and set asOrganizationId
         */
        test('Cannot delete registrations as admin if no write permission to group but does have userManager permissions', async () => {
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization,
                token,
            } = await initData({
                permissionLevel: PermissionLevel.Read,
                linkMembersToUser: true,
            });

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 0,
                customer: null,
                asOrganizationId: organization.id,
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                /No permission to delete this registration/,
            );
        });

        test('Should fail if registration does not exist anymore', async () => {
            // #region arrange
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization,
                token,
            } = await initData();

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group2 = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice = group2.settings.prices[0];

            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group2.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 500,
                customer: null,
                asOrganizationId: organization.id,
            });
            // #endregion

            // #region act and assert
            await registration.delete();
            await expect(post(body, organization, token)).rejects.toThrow('Registration not found');
            // #endregion
        });

        test('Should fail if already deleted', async () => {
            // #region arrange
            const {
                member,
                group: group1,
                groupPrice: groupPrice1,
                organization,
                token,
            } = await initData();

            const registration = await new RegistrationFactory({
                member,
                group: group1,
                groupPrice: groupPrice1,
            }).create();

            const group2 = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice2 = group2.settings.prices[0];

            const group3 = await new GroupFactory({
                organization,
                price: 3000,
                stock: 5,
            }).create();

            const groupPrice3 = group3.settings.prices[0];

            const body1 = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice: groupPrice2,
                            organizationId: organization.id,
                            groupId: group2.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                customer: null,
                asOrganizationId: organization.id,
            });

            const body2 = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            replaceRegistrationIds: [],
                            options: [],
                            groupPrice: groupPrice3,
                            organizationId: organization.id,
                            groupId: group3.id,
                            memberId: member.id,
                        }),
                    ],
                    balanceItems: [],
                    deleteRegistrations: [
                        IDDeleteRegisterItem.create({ registrationId: registration.id }),
                    ],
                }),
                administrationFee: 0,
                freeContribution: 0,
                paymentMethod: PaymentMethod.PointOfSale,
                totalPrice: 3000,
                customer: null,
                asOrganizationId: organization.id,
            });
            // #endregion

            // #region act and assert
            await post(body1, organization, token);
            await expect(post(body2, organization, token)).rejects.toThrow(
                /Cannot delete inactive registration/,
            );
            // #endregion
        });
    });

    describe('Maximum members under concurrent registrations', () => {
        beforeEach(() => {
            defaultPermissionLevel = PermissionLevel.None;
            defaultLinkMembersToUser = true;
        });

        /**
         * Each user has their own family with one member, like unrelated users registering at the same time.
         */
        async function initUsers({
            organization,
            amount,
        }: {
            organization: Organization;
            amount: number;
        }) {
            const users: { member: MemberWithUsersRegistrationsAndGroups; token: Token }[] = [];
            for (let i = 0; i < amount; i++) {
                const user = await new UserFactory({ organization }).create();
                const member = await new MemberFactory({ organization, user }).create();
                users.push({ member, token: await SessionService.createSession(user) });
            }
            return users;
        }

        function buildBody({
            organization,
            group,
            member,
            paymentMethod,
            groupPrice = group.settings.prices[0],
        }: {
            organization: Organization;
            group: Group;
            member: MemberWithUsersRegistrationsAndGroups;
            paymentMethod: PaymentMethod;
            groupPrice?: GroupPrice;
        }) {
            return IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                paymentMethod,
                redirectUrl: new URL('https://www.example.com'),
                cancelUrl: new URL('https://www.example.com'),
                totalPrice: groupPrice.price.price,
            });
        }

        /**
         * A group without a maximum, but with a limited and an unlimited price: only the limited price can sell out.
         */
        async function initGroupWithLimitedPrice({
            organization,
            stock,
            price,
        }: {
            organization: Organization;
            stock: number;
            price: number;
        }) {
            const group = await new GroupFactory({ organization, price, stock }).create();
            group.settings.prices.push(
                GroupPrice.create({
                    name: new TranslatedString('Unlimited'),
                    price: ReduceablePrice.create({ price }),
                }),
            );
            await group.save();
            return { group, limitedPrice: group.settings.prices[0] };
        }

        test('A pending online payment reserves the spot for the next registration', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 1,
            }).create();
            const [first, second] = await initUsers({ organization, amount: 2 });

            const response = await post(
                buildBody({
                    organization,
                    group,
                    member: first.member,
                    paymentMethod: PaymentMethod.Payconiq,
                }),
                organization,
                first.token,
            );
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);
            expect(response.body.registrations[0].reservedUntil).toEqual(expect.any(Date));
            // The response shows the occupancy including this reservation
            expect(response.body.registrations[0].group.settings.reservedMembers).toBe(1);

            // The first user did not pay yet, but their spot is taken until the reservation expires
            await expect(
                post(
                    buildBody({
                        organization,
                        group,
                        member: second.member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                    organization,
                    second.token,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('maximum_reached'));

            await QueueHandler.awaitAll();
            await group.refresh();
            expect(group.settings.registeredMembers).toBe(0);
            expect(group.settings.reservedMembers).toBe(1);
        });

        test('A pending online payment reserves the stock of a limited price', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const { group, limitedPrice } = await initGroupWithLimitedPrice({
                organization,
                stock: 1,
                price: 1500,
            });
            const [first, second] = await initUsers({ organization, amount: 2 });

            const response = await post(
                buildBody({
                    organization,
                    group,
                    groupPrice: limitedPrice,
                    member: first.member,
                    paymentMethod: PaymentMethod.Payconiq,
                }),
                organization,
                first.token,
            );
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);
            expect(response.body.registrations[0].reservedUntil).toEqual(expect.any(Date));

            await expect(
                post(
                    buildBody({
                        organization,
                        group,
                        groupPrice: limitedPrice,
                        member: second.member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                    organization,
                    second.token,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('stock_empty'));

            await QueueHandler.awaitAll();
            await group.refresh();
            expect(group.settings.reservedMembers).toBe(1);
            expect(
                StockReservation.getAmount('GroupPrice', limitedPrice.id, group.stockReservations),
            ).toBe(limitedPrice.stock);
        });

        test('A pending online payment reserves the stock of a limited option', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({ organization, price: 1500 }).create();
            const option = GroupOption.create({
                name: 'option 1',
                stock: 1,
                price: ReduceablePrice.create({ price: 0 }),
            });
            const optionMenu = GroupOptionMenu.create({
                name: 'option menu 1',
                multipleChoice: true,
                options: [option],
            });
            group.settings.optionMenus = [optionMenu];
            await group.save();
            const [first, second] = await initUsers({ organization, amount: 2 });

            const withOption = (member: MemberWithUsersRegistrationsAndGroups) => {
                const body = buildBody({
                    organization,
                    group,
                    member,
                    paymentMethod: PaymentMethod.Payconiq,
                });
                body.cart.items[0].options = [
                    RegisterItemOption.create({ option, optionMenu, amount: 1 }),
                ];
                return body;
            };

            const response = await post(withOption(first.member), organization, first.token);
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);
            expect(response.body.registrations[0].reservedUntil).toEqual(expect.any(Date));

            await expect(
                post(withOption(second.member), organization, second.token),
            ).rejects.toThrow(STExpect.errorWithCode('stock_empty'));

            await QueueHandler.awaitAll();
            await group.refresh();
            expect(group.settings.reservedMembers).toBe(1);
            expect(
                StockReservation.getAmount('GroupOption', option.id, group.stockReservations),
            ).toBe(1);
        });

        test('A checkout succeeds when updating the occupancy fails afterwards', async () => {
            const { organization } = await initOrganization();
            const group = await new GroupFactory({
                organization,
                price: 0,
                maxMembers: 5,
            }).create();
            const [first] = await initUsers({ organization, amount: 1 });

            // The registration and its payment exist by then, so failing would make the client try again
            vitest
                .spyOn(
                    RegisterMembersEndpoint.prototype as unknown as {
                        updateOccupancy: () => Promise<void>;
                    },
                    'updateOccupancy',
                )
                .mockRejectedValueOnce(new Error('Database unavailable'));

            const response = await post(
                buildBody({
                    organization,
                    group,
                    member: first.member,
                    paymentMethod: PaymentMethod.PointOfSale,
                }),
                organization,
                first.token,
            );
            expect(response.body.registrations).toHaveLength(1);
        });

        test('A checkout frees its reserved spot when creating the payment fails', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 1,
            }).create();
            const [first, second] = await initUsers({ organization, amount: 2 });

            vitest
                .spyOn(PaymentService, 'createPayment')
                .mockRejectedValueOnce(
                    new SimpleError({ code: 'payment_failed', message: 'Payment failed' }),
                );
            await expect(
                post(
                    buildBody({
                        organization,
                        group,
                        member: first.member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                    organization,
                    first.token,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('payment_failed'));

            // The spot is available right away, not only when the reservation expires
            const response = await post(
                buildBody({
                    organization,
                    group,
                    member: second.member,
                    paymentMethod: PaymentMethod.Payconiq,
                }),
                organization,
                second.token,
            );
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);

            await QueueHandler.awaitAll();
            const reserved = await Registration.where({
                groupId: group.id,
                reservedUntil: { sign: '>', value: new Date() },
            });
            expect(reserved.map((r) => r.memberId)).toEqual([second.member.id]);

            await group.refresh();
            expect(group.settings.reservedMembers).toBe(1);
        });

        test('A checkout is refused when a family member it loaded was changed by another checkout before it was locked', async () => {
            const { organization, member, otherMembers, group, groupPrice, token } = await initData(
                {
                    permissionLevel: PermissionLevel.Full,
                    linkMembersToUser: true,
                    otherMemberAmount: 1,
                },
            );
            const registration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();

            // Pause the deletion right after it loaded the family, before it locks the family members
            const load = Member.getFamilyWithRegistrations.bind(Member);
            let loadedFamily!: () => void;
            const loaded = new Promise<void>((resolve) => {
                loadedFamily = resolve;
            });
            let continueLoading!: () => void;
            const continued = new Promise<void>((resolve) => {
                continueLoading = resolve;
            });
            vitest
                .spyOn(Member, 'getFamilyWithRegistrations')
                .mockImplementationOnce(async (...args) => {
                    const family = await load(...args);
                    loadedFamily();
                    await continued;
                    return family;
                });

            const deletion = post(
                IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        deleteRegistrations: [
                            IDDeleteRegisterItem.create({ registrationId: registration.id }),
                        ],
                    }),
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 0,
                    asOrganizationId: organization.id,
                }),
                organization,
                token,
            );
            await withinSeconds(loaded);

            try {
                // Meanwhile a family member registers, which can change the bundle discounts
                const otherGroup = await new GroupFactory({ organization, price: 0 }).create();
                await withinSeconds(
                    post(
                        buildBody({
                            organization,
                            group: otherGroup,
                            member: otherMembers[0],
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                        organization,
                        token,
                    ),
                );
            } finally {
                continueLoading();
            }

            // The deletion would calculate the discounts on outdated family data
            await expect(deletion).rejects.toThrow(STExpect.errorWithCode('checkout_in_progress'));
            await registration.refresh();
            expect(registration.deactivatedAt).toBeNull();
        });

        test('A family checkout that was refused before saving anything does not refuse the other one', async () => {
            const { organization, member, otherMembers, token } = await initData({
                otherMemberAmount: 1,
            });
            const group = await new GroupFactory({ organization, price: 0 }).create();

            // Pause the first checkout right after it loaded the family, before it locks the family members
            const load = Member.getMembersWithRegistrationForUser.bind(Member);
            let loadedFamily!: () => void;
            const loaded = new Promise<void>((resolve) => {
                loadedFamily = resolve;
            });
            let continueLoading!: () => void;
            const continued = new Promise<void>((resolve) => {
                continueLoading = resolve;
            });
            vitest
                .spyOn(Member, 'getMembersWithRegistrationForUser')
                .mockImplementationOnce(async (...args) => {
                    const family = await load(...args);
                    loadedFamily();
                    await continued;
                    return family;
                });

            const first = post(
                buildBody({
                    organization,
                    group,
                    member,
                    paymentMethod: PaymentMethod.PointOfSale,
                }),
                organization,
                token,
            );
            await withinSeconds(loaded);

            try {
                // The sibling's checkout is refused, because the first one holds the member
                await expect(
                    withinSeconds(
                        post(
                            buildBody({
                                organization,
                                group,
                                member: otherMembers[0],
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                            organization,
                            token,
                        ),
                    ),
                ).rejects.toThrow(STExpect.errorWithCode('checkout_in_progress'));
            } finally {
                continueLoading();
            }

            // It saved nothing, so the data the first checkout loaded is still up to date
            const response = await first;
            expect(response.body.registrations).toHaveLength(1);
        });

        test('A reused registration whose stock cannot be reserved fails the checkout without using a spot', async () => {
            const { organization, group, groupPrice, token, member } = await initData();
            // Reused because it was deactivated recently
            const previous = await new RegistrationFactory({
                member,
                group,
                groupPrice,
                deactivatedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
            }).create();

            // Reserving its stock fails
            const unsafeStockUpdate =
                RegistrationService.unsafeStockUpdate.bind(RegistrationService);
            let failed = false;
            vitest
                .spyOn(RegistrationService, 'unsafeStockUpdate')
                .mockImplementation(async (registration) => {
                    if (!failed && registration.id === previous.id && registration.reservedUntil) {
                        failed = true;
                        throw new SimpleError({ code: 'stock_update_failed', message: 'Failed' });
                    }
                    return await unsafeStockUpdate(registration);
                });

            await expect(
                post(
                    buildBody({
                        organization,
                        group,
                        member,
                        groupPrice,
                        paymentMethod: PaymentMethod.PointOfSale,
                    }),
                    organization,
                    token,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('stock_update_failed'));

            await QueueHandler.awaitAll();
            await previous.refresh();
            expect(previous.reservedUntil).toBeNull();
            expect(previous.deactivatedAt).not.toBeNull();
            await group.refresh();
            expect(
                StockReservation.getAmount('GroupPrice', groupPrice.id, group.stockReservations),
            ).toBe(0);
        });

        test('A failed checkout keeps its reservation when freeing the stock fails, so it expires later', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 1,
            }).create();
            const [first] = await initUsers({ organization, amount: 1 });

            let paymentFailed = false;
            vitest.spyOn(PaymentService, 'createPayment').mockImplementationOnce(() => {
                paymentFailed = true;
                return Promise.reject(
                    new SimpleError({ code: 'payment_failed', message: 'Payment failed' }),
                );
            });
            const updateStockReservations = Group.updateStockReservations.bind(Group);
            vitest
                .spyOn(Group, 'updateStockReservations')
                .mockImplementation(async (groupId, changes) => {
                    if (paymentFailed) {
                        throw new Error('Database unavailable');
                    }
                    return await updateStockReservations(groupId, changes);
                });

            await expect(
                post(
                    buildBody({
                        organization,
                        group,
                        member: first.member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                    organization,
                    first.token,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('payment_failed'));

            // The stock is still used, so the registration still has to hold the reservation
            await QueueHandler.awaitAll();
            const [registration] = await Registration.where({ groupId: group.id });
            expect(registration.reservedUntil).not.toBeNull();
            await group.refresh();
            expect(StockReservation.getAmount('GroupPrice', null, group.stockReservations)).toBe(1);

            // When the reservation expires, its stock is freed
            vitest.restoreAllMocks();
            registration.reservedUntil = new Date(Date.now() - 1000);
            await registration.save();
            await RegistrationService.freeExpiredReservations();

            await registration.refresh();
            expect(registration.reservedUntil).toBeNull();
            await group.refresh();
            expect(StockReservation.getAmount('GroupPrice', null, group.stockReservations)).toBe(0);
            expect(group.settings.reservedMembers).toBe(0);
        });

        test('A checkout keeps its reservation when it fails after the payment was created', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 1,
            }).create();
            const [first] = await initUsers({ organization, amount: 1 });

            // Fail on the first balance update after the payment was created
            const createPayment = PaymentService.createPayment.bind(PaymentService);
            let paymentCreated = false;
            vitest.spyOn(PaymentService, 'createPayment').mockImplementation(async (...args) => {
                const result = await createPayment(...args);
                paymentCreated = true;
                return result;
            });
            const updatePaidAndPending =
                BalanceItemService.updatePaidAndPending.bind(BalanceItemService);
            vitest
                .spyOn(BalanceItemService, 'updatePaidAndPending')
                .mockImplementation(async (items) => {
                    await updatePaidAndPending(items);
                    if (paymentCreated) {
                        throw new SimpleError({ code: 'failed_later', message: 'Failed later' });
                    }
                });

            await expect(
                post(
                    buildBody({
                        organization,
                        group,
                        member: first.member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                    organization,
                    first.token,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('failed_later'));

            // The payment can still succeed, so the spot stays reserved for it
            await QueueHandler.awaitAll();
            const registrations = await Registration.where({ groupId: group.id });
            expect(registrations).toHaveLength(1);
            expect(registrations[0].reservedUntil).not.toBeNull();

            await group.refresh();
            expect(StockReservation.getAmount('GroupPrice', null, group.stockReservations)).toBe(1);
        });

        test('A checkout frees the reservations it already saved when reserving fails', async () => {
            const { organization, member, otherMembers, token } = await initData({
                otherMemberAmount: 1,
            });
            const group = await new GroupFactory({
                organization,
                price: 0,
                maxMembers: 5,
            }).create();
            const body = buildBody({
                organization,
                group,
                member,
                paymentMethod: PaymentMethod.PointOfSale,
            });
            body.cart.items.push(
                IDRegisterItem.create({
                    id: uuidv4(),
                    groupPrice: group.settings.prices[0],
                    organizationId: organization.id,
                    groupId: group.id,
                    memberId: otherMembers[0].id,
                }),
            );

            // Saving the second reservation fails
            const save = Registration.prototype.save;
            let reservations = 0;
            vitest.spyOn(Registration.prototype, 'save').mockImplementation(async function (
                this: Registration,
            ) {
                if (this.reservedUntil !== null && ++reservations === 2) {
                    throw new SimpleError({ code: 'save_failed', message: 'Save failed' });
                }
                return await save.call(this);
            });

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('save_failed'),
            );

            await QueueHandler.awaitAll();
            const registrations = await Registration.where({ groupId: group.id });
            expect(registrations).toHaveLength(1);
            expect(registrations[0].reservedUntil).toBeNull();

            await group.refresh();
            expect(StockReservation.getAmount('GroupPrice', null, group.stockReservations)).toBe(0);
        });

        test('A checkout that is creating its payment does not hold up the next checkout', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 2,
            }).create();
            const [first, second, third] = await initUsers({ organization, amount: 3 });
            const checkout = (user: {
                member: MemberWithUsersRegistrationsAndGroups;
                token: Token;
            }) =>
                post(
                    buildBody({
                        organization,
                        group,
                        member: user.member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                    organization,
                    user.token,
                );

            const payment = holdFirstPayment();
            const firstResponse = checkout(first);
            await payment.started;

            try {
                const response = await withinSeconds(checkout(second));
                expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);

                // The first checkout is still creating its payment, but its reservation already holds a spot
                await expect(withinSeconds(checkout(third))).rejects.toThrow(
                    STExpect.errorWithCode('maximum_reached'),
                );
            } finally {
                payment.release();
            }

            const { body } = await firstResponse;
            expect(body.paymentUrl).toMatch(/payconiq-checkout\.test/);
        });

        test('A second checkout for the same member is refused while the first one is finishing', async () => {
            const { organization, member, token } = await initData();
            // No limits, so no reservation protects against registering the member twice
            const group = await new GroupFactory({ organization, price: 0 }).create();
            const body = buildBody({
                organization,
                group,
                member,
                paymentMethod: PaymentMethod.PointOfSale,
            });

            const payment = holdFirstPayment();
            const firstResponse = post(body, organization, token);
            await payment.started;

            try {
                await expect(withinSeconds(post(body, organization, token))).rejects.toThrow(
                    STExpect.errorWithCode('checkout_in_progress'),
                );
            } finally {
                payment.release();
            }
            await firstResponse;

            await QueueHandler.awaitAll();
            const registrations = await Registration.where({ groupId: group.id });
            expect(registrations).toHaveLength(1);
            expect(registrations[0].registeredAt).not.toBeNull();
        });

        test('A checkout for another member of the same family is refused while the first one is finishing', async () => {
            const { organization, member, otherMembers, token } = await initData({
                otherMemberAmount: 1,
            });
            const group = await new GroupFactory({ organization, price: 0 }).create();

            const payment = holdFirstPayment();
            const firstResponse = post(
                buildBody({
                    organization,
                    group,
                    member,
                    paymentMethod: PaymentMethod.PointOfSale,
                }),
                organization,
                token,
            );
            await payment.started;

            try {
                // The bundle discounts of the sibling depend on the first checkout
                await expect(
                    withinSeconds(
                        post(
                            buildBody({
                                organization,
                                group,
                                member: otherMembers[0],
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                            organization,
                            token,
                        ),
                    ),
                ).rejects.toThrow(STExpect.errorWithCode('checkout_in_progress'));
            } finally {
                payment.release();
            }
            await firstResponse;
        });

        test('A balance item that is canceled while a checkout loads it is not paid', async () => {
            const { organization, member, user, group, groupPrice, token } = await initData({
                permissionLevel: PermissionLevel.Full,
                linkMembersToUser: true,
            });
            await initPayconiq({ organization });
            const registration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                userId: user.id,
                registrationId: registration.id,
                type: BalanceItemType.Registration,
                amount: 1,
                unitPrice: 2000,
            }).create();

            // Pause the payment checkout right after it loaded the balance item and the members
            const load = Member.getMembersWithRegistrationForUser.bind(Member);
            let loadedMembers!: () => void;
            const loaded = new Promise<void>((resolve) => {
                loadedMembers = resolve;
            });
            let continueLoading!: () => void;
            const continued = new Promise<void>((resolve) => {
                continueLoading = resolve;
            });
            vitest
                .spyOn(Member, 'getMembersWithRegistrationForUser')
                .mockImplementationOnce(async (...args) => {
                    const members = await load(...args);
                    loadedMembers();
                    await continued;
                    return members;
                });

            const paymentResponse = post(
                IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        balanceItems: [
                            BalanceItemCartItem.create({
                                item: balanceItem.getStructure(),
                                price: 2000,
                            }),
                        ],
                    }),
                    paymentMethod: PaymentMethod.Payconiq,
                    redirectUrl: new URL('https://www.example.com'),
                    cancelUrl: new URL('https://www.example.com'),
                    totalPrice: 2000,
                }),
                organization,
                token,
            );
            await withinSeconds(loaded);

            try {
                // Meanwhile an administrator deletes the registration, which cancels its balance item
                await withinSeconds(
                    post(
                        IDRegisterCheckout.create({
                            cart: IDRegisterCart.create({
                                deleteRegistrations: [
                                    IDDeleteRegisterItem.create({
                                        registrationId: registration.id,
                                    }),
                                ],
                            }),
                            paymentMethod: PaymentMethod.PointOfSale,
                            totalPrice: 0,
                            asOrganizationId: organization.id,
                        }),
                        organization,
                        token,
                    ),
                );
            } finally {
                continueLoading();
            }

            // The deletion released the member and the registration after the payment checkout loaded them
            await expect(paymentResponse).rejects.toThrow(
                STExpect.errorWithCode('checkout_in_progress'),
            );
            expect(await Payment.where({ organizationId: organization.id })).toHaveLength(0);
        });

        test('A balance item of a paying organization that is canceled while a checkout loads it is not paid', async () => {
            const { organization, member, group, groupPrice, token } = await initData({
                permissionLevel: PermissionLevel.Full,
            });
            const payingOrganization = await new OrganizationFactory({}).create();
            const company = Company.create({});
            payingOrganization.meta.companies.push(company);
            await payingOrganization.save();
            const { admin, adminToken } = await initAdmin({ organization: payingOrganization });

            const registration = await new RegistrationFactory({
                member,
                group,
                groupPrice,
            }).create();
            registration.payingOrganizationId = payingOrganization.id;
            await registration.save();

            // Without a member, so locking the members doesn't protect it
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: null,
                userId: null,
                payingOrganizationId: payingOrganization.id,
                registrationId: registration.id,
                type: BalanceItemType.Registration,
                amount: 1,
                unitPrice: 2000,
            }).create();

            // Pause the payment checkout right after it loaded the balance item and the members
            const load = Member.getBlobByIds.bind(Member);
            let loadedMembers!: () => void;
            const loaded = new Promise<void>((resolve) => {
                loadedMembers = resolve;
            });
            let continueLoading!: () => void;
            const continued = new Promise<void>((resolve) => {
                continueLoading = resolve;
            });
            vitest.spyOn(Member, 'getBlobByIds').mockImplementationOnce(async (...args) => {
                const members = await load(...args);
                loadedMembers();
                await continued;
                return members;
            });

            const paymentResponse = post(
                IDRegisterCheckout.create({
                    cart: IDRegisterCart.create({
                        balanceItems: [
                            BalanceItemCartItem.create({
                                item: balanceItem.getStructure(),
                                price: 2000,
                            }),
                        ],
                    }),
                    paymentMethod: PaymentMethod.PointOfSale,
                    totalPrice: 2000,
                    asOrganizationId: payingOrganization.id,
                    customer: PaymentCustomer.create({
                        firstName: admin.firstName,
                        lastName: admin.lastName,
                        email: admin.email,
                        company,
                    }),
                }),
                organization,
                adminToken,
            );
            await withinSeconds(loaded);

            try {
                // Meanwhile an administrator deletes the registration, which cancels its balance item
                await withinSeconds(
                    post(
                        IDRegisterCheckout.create({
                            cart: IDRegisterCart.create({
                                deleteRegistrations: [
                                    IDDeleteRegisterItem.create({
                                        registrationId: registration.id,
                                    }),
                                ],
                            }),
                            paymentMethod: PaymentMethod.PointOfSale,
                            totalPrice: 0,
                            asOrganizationId: organization.id,
                        }),
                        organization,
                        token,
                    ),
                );
            } finally {
                continueLoading();
            }

            await expect(paymentResponse).rejects.toThrow(
                STExpect.errorWithCode('checkout_in_progress'),
            );
            expect(await Payment.where({ organizationId: organization.id })).toHaveLength(0);
        });

        test('The same balance item cannot be paid by two checkouts at the same time', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });

            // Without members, only the balance item itself is shared by both checkouts
            const user = await new UserFactory({ organization }).create();
            const token = await SessionService.createSession(user);
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                userId: user.id,
                type: BalanceItemType.Registration,
                amount: 1,
                unitPrice: 2000,
            }).create();
            const body = IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    balanceItems: [
                        BalanceItemCartItem.create({
                            item: balanceItem.getStructure(),
                            price: 2000,
                        }),
                    ],
                }),
                paymentMethod: PaymentMethod.Payconiq,
                redirectUrl: new URL('https://www.example.com'),
                cancelUrl: new URL('https://www.example.com'),
                totalPrice: 2000,
            });

            const payment = holdFirstPayment();
            const firstResponse = post(body, organization, token);
            await payment.started;

            try {
                await expect(withinSeconds(post(body, organization, token))).rejects.toThrow(
                    STExpect.errorWithCode('checkout_in_progress'),
                );
            } finally {
                payment.release();
            }
            await firstResponse;

            await balanceItem.refresh();
            expect(balanceItem.pricePending).toBe(2000);
        });

        test('Activating a reserved registration never lowers the used stock in between', async () => {
            const { organization } = await initOrganization();
            const group = await new GroupFactory({
                organization,
                price: 0,
                maxMembers: 2,
            }).create();
            const [first] = await initUsers({ organization, amount: 1 });

            // Another checkout could read the group at any of these saves
            const usedStock: number[] = [];
            const save = Group.prototype.save;
            vitest.spyOn(Group.prototype, 'save').mockImplementation(async function (this: Group) {
                if (this.id === group.id) {
                    usedStock.push(
                        StockReservation.getAmount('GroupPrice', null, this.stockReservations),
                    );
                }
                return await save.call(this);
            });

            await post(
                buildBody({
                    organization,
                    group,
                    member: first.member,
                    paymentMethod: PaymentMethod.PointOfSale,
                }),
                organization,
                first.token,
            );
            await QueueHandler.awaitAll();

            const registrations = await Registration.where({ groupId: group.id });
            expect(registrations).toHaveLength(1);
            expect(registrations[0].registeredAt).not.toBeNull();

            // Reserved in the queue, then activated outside of it
            expect(usedStock[0]).toBe(1);
            expect(usedStock).not.toContain(0);

            await group.refresh();
            expect(StockReservation.getAmount('GroupPrice', null, group.stockReservations)).toBe(1);
        });

        test('A registration by an administrator is reserved and then activated', async () => {
            const { organization, member, group, groupPrice, token } = await initData({
                permissionLevel: PermissionLevel.Full,
                linkMembersToUser: false,
            });
            const body = buildBody({
                organization,
                group,
                member,
                paymentMethod: PaymentMethod.PointOfSale,
                groupPrice,
            });
            body.asOrganizationId = organization.id;

            const response = await post(body, organization, token);
            expect(response.body.registrations).toHaveLength(1);
            expect(response.body.registrations[0].registeredAt).not.toBeNull();
            expect(response.body.registrations[0].reservedUntil).toBeNull();

            await QueueHandler.awaitAll();
            await group.refresh();
            expect(
                StockReservation.getAmount('GroupPrice', groupPrice.id, group.stockReservations),
            ).toBe(1);
            expect(group.settings.registeredMembers).toBe(1);
            expect(group.settings.reservedMembers).toBe(0);
        });

        test('A registration by an administrator frees its reserved stock when it fails', async () => {
            const { organization, member, group, groupPrice, token } = await initData({
                permissionLevel: PermissionLevel.Full,
                linkMembersToUser: false,
            });
            const body = buildBody({
                organization,
                group,
                member,
                paymentMethod: PaymentMethod.PointOfSale,
                groupPrice,
            });
            body.asOrganizationId = organization.id;

            vitest
                .spyOn(BalanceItemService, 'markPaid')
                .mockRejectedValueOnce(
                    new SimpleError({ code: 'mark_paid_failed', message: 'Failed' }),
                );
            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('mark_paid_failed'),
            );

            await QueueHandler.awaitAll();
            const registrations = await Registration.where({ groupId: group.id });
            expect(registrations).toHaveLength(1);
            expect(registrations[0].registeredAt).toBeNull();
            expect(registrations[0].reservedUntil).toBeNull();

            await group.refresh();
            expect(
                StockReservation.getAmount('GroupPrice', groupPrice.id, group.stockReservations),
            ).toBe(0);
            expect(group.settings.reservedMembers).toBe(0);

            // The failed checkout no longer blocks the member
            const response = await post(body, organization, token);
            expect(response.body.registrations[0].registeredAt).not.toBeNull();
        });

        test('A pending online payment does not reserve a spot in a group without limits', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({ organization, price: 1500 }).create();
            const [first] = await initUsers({ organization, amount: 1 });

            const response = await post(
                buildBody({
                    organization,
                    group,
                    member: first.member,
                    paymentMethod: PaymentMethod.Payconiq,
                }),
                organization,
                first.token,
            );
            expect(response.body.paymentUrl).toMatch(/payconiq-checkout\.test/);
            expect(response.body.registrations[0].reservedUntil).toBeNull();

            await QueueHandler.awaitAll();
            await group.refresh();
            expect(group.settings.reservedMembers).toBe(0);
            expect(group.stockReservations.length).toBe(0);
        });

        test('One user registering two members for the last spot is rejected as a whole', async () => {
            const { organization, member, otherMembers, token } = await initData({
                otherMemberAmount: 1,
            });
            const group = await new GroupFactory({
                organization,
                price: 0,
                maxMembers: 2,
            }).create();
            const [taker] = await initUsers({ organization, amount: 1 });
            await post(
                buildBody({
                    organization,
                    group,
                    member: taker.member,
                    paymentMethod: PaymentMethod.PointOfSale,
                }),
                organization,
                taker.token,
            );

            const body = buildBody({
                organization,
                group,
                member,
                paymentMethod: PaymentMethod.PointOfSale,
            });
            body.cart.items.push(
                IDRegisterItem.create({
                    id: uuidv4(),
                    groupPrice: group.settings.prices[0],
                    organizationId: organization.id,
                    groupId: group.id,
                    memberId: otherMembers[0].id,
                }),
            );

            await expect(post(body, organization, token)).rejects.toThrow(
                STExpect.errorWithCode('maximum_reached'),
            );

            await QueueHandler.awaitAll();
            const registrations = await Registration.where({
                groupId: group.id,
                registeredAt: { sign: '!=', value: null },
                deactivatedAt: null,
            });
            expect(registrations.map((r) => r.memberId)).toEqual([taker.member.id]);

            await group.refresh();
            expect(group.settings.registeredMembers).toBe(1);
        });

        test('Concurrent free registrations never exceed the maximum', async () => {
            const { organization } = await initOrganization();
            const group = await new GroupFactory({
                organization,
                price: 0,
                maxMembers: 2,
            }).create();
            const users = await initUsers({ organization, amount: 6 });

            const results = await Promise.allSettled(
                users.map(({ member, token }) =>
                    post(
                        buildBody({
                            organization,
                            group,
                            member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                        organization,
                        token,
                    ),
                ),
            );

            const fulfilled = results.filter((r) => r.status === 'fulfilled');
            const rejected = results.filter((r) => r.status === 'rejected');
            expect(fulfilled.length).toBe(2);
            expect(rejected.length).toBe(4);
            for (const result of rejected) {
                expect(() => {
                    throw result.reason;
                }).toThrow(STExpect.errorWithCode('maximum_reached'));
            }

            await QueueHandler.awaitAll();

            const registrations = await Registration.where({
                groupId: group.id,
                registeredAt: { sign: '!=', value: null },
                deactivatedAt: null,
            });
            expect(registrations.length).toBe(2);

            await group.refresh();
            expect(group.settings.registeredMembers).toBe(2);
            expect(group.settings.reservedMembers).toBe(0);
        });

        test('Concurrent online payments never reserve more than the maximum', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const group = await new GroupFactory({
                organization,
                price: 1500,
                maxMembers: 2,
            }).create();
            const users = await initUsers({ organization, amount: 6 });

            const results = await Promise.allSettled(
                users.map(({ member, token }) =>
                    post(
                        buildBody({
                            organization,
                            group,
                            member,
                            paymentMethod: PaymentMethod.Payconiq,
                        }),
                        organization,
                        token,
                    ),
                ),
            );

            const fulfilled = results.filter((r) => r.status === 'fulfilled');
            const rejected = results.filter((r) => r.status === 'rejected');
            expect(fulfilled.length).toBe(2);
            expect(rejected.length).toBe(4);
            for (const result of fulfilled) {
                expect(result.value.body.paymentUrl).toMatch(/payconiq-checkout\.test/);
            }
            for (const result of rejected) {
                expect(() => {
                    throw result.reason;
                }).toThrow(STExpect.errorWithCode('maximum_reached'));
            }

            await QueueHandler.awaitAll();

            const reserved = await Registration.where({
                groupId: group.id,
                registeredAt: null,
                reservedUntil: { sign: '>', value: new Date() },
            });
            expect(reserved.length).toBe(2);

            await group.refresh();
            expect(group.settings.registeredMembers).toBe(0);
            expect(group.settings.reservedMembers).toBe(2);
        });

        test('Concurrent free registrations never exceed the stock of a limited price', async () => {
            const { organization } = await initOrganization();
            const { group, limitedPrice } = await initGroupWithLimitedPrice({
                organization,
                stock: 2,
                price: 0,
            });
            const users = await initUsers({ organization, amount: 6 });

            const results = await Promise.allSettled(
                users.map(({ member, token }) =>
                    post(
                        buildBody({
                            organization,
                            group,
                            groupPrice: limitedPrice,
                            member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                        organization,
                        token,
                    ),
                ),
            );

            expect(results.filter((r) => r.status === 'fulfilled').length).toBe(2);
            const rejected = results.filter((r) => r.status === 'rejected');
            expect(rejected.length).toBe(4);
            for (const result of rejected) {
                expect(() => {
                    throw result.reason;
                }).toThrow(STExpect.errorWithCode('stock_empty'));
            }

            await QueueHandler.awaitAll();
            await group.refresh();
            expect(group.settings.registeredMembers).toBe(2);
            expect(
                StockReservation.getAmount('GroupPrice', limitedPrice.id, group.stockReservations),
            ).toBe(limitedPrice.stock);
        });

        test('Concurrent online payments never reserve more than the stock of a limited price', async () => {
            const { organization } = await initOrganization();
            await initPayconiq({ organization });
            const { group, limitedPrice } = await initGroupWithLimitedPrice({
                organization,
                stock: 2,
                price: 1500,
            });
            const users = await initUsers({ organization, amount: 6 });

            const results = await Promise.allSettled(
                users.map(({ member, token }) =>
                    post(
                        buildBody({
                            organization,
                            group,
                            groupPrice: limitedPrice,
                            member,
                            paymentMethod: PaymentMethod.Payconiq,
                        }),
                        organization,
                        token,
                    ),
                ),
            );

            expect(results.filter((r) => r.status === 'fulfilled').length).toBe(2);
            const rejected = results.filter((r) => r.status === 'rejected');
            expect(rejected.length).toBe(4);
            for (const result of rejected) {
                expect(() => {
                    throw result.reason;
                }).toThrow(STExpect.errorWithCode('stock_empty'));
            }

            await QueueHandler.awaitAll();

            const reserved = await Registration.where({
                groupId: group.id,
                registeredAt: null,
                reservedUntil: { sign: '>', value: new Date() },
            });
            expect(reserved.length).toBe(2);

            await group.refresh();
            expect(group.settings.registeredMembers).toBe(0);
            expect(group.settings.reservedMembers).toBe(2);
            expect(
                StockReservation.getAmount('GroupPrice', limitedPrice.id, group.stockReservations),
            ).toBe(limitedPrice.stock);
        });

        describe('Checkouts waiting in the queue', () => {
            let unblockQueue: (() => void) | null = null;

            afterEach(() => {
                // Unblock the queue when a test failed before releasing it
                unblockQueue?.();
                unblockQueue = null;
            });

            /**
             * Keeps the checkout queue of the organization busy, and starts a checkout that has to wait behind it.
             */
            async function startQueuedCheckout({
                socket,
            }: { socket?: { destroyed: boolean } } = {}) {
                const { organization } = await initOrganization();
                await initPayconiq({ organization });
                const group = await new GroupFactory({
                    organization,
                    price: 1500,
                    maxMembers: 10,
                }).create();
                const [{ member, token }] = await initUsers({ organization, amount: 1 });

                const queue = { queue: 'register-members', id: organization.id } as const;
                const released = new Promise<void>((resolve) => {
                    unblockQueue = resolve;
                });
                const blocker = QueueHandler.schedule({ ...queue, handler: () => released });

                const request = Request.buildJson(
                    'POST',
                    baseUrl,
                    organization.getApiHost(),
                    buildBody({
                        organization,
                        group,
                        member,
                        paymentMethod: PaymentMethod.Payconiq,
                    }),
                );
                request.headers.authorization = 'Bearer ' + token.accessToken;
                if (socket) {
                    request.request = { socket } as IncomingMessage;
                }
                const response = testServer.test(endpoint, request);
                await vitest.waitFor(() => expect(QueueHandler.getSize(queue)).toBe(2));

                return {
                    organization,
                    group,
                    member,
                    response,
                    releaseQueue: async () => {
                        unblockQueue?.();
                        await blocker;
                    },
                };
            }

            async function expectNothingCreated({
                organization,
                group,
                member,
            }: {
                organization: Organization;
                group: Group;
                member: MemberWithUsersRegistrationsAndGroups;
            }) {
                await QueueHandler.awaitAll();
                expect(await Registration.where({ groupId: group.id })).toHaveLength(0);
                expect(await BalanceItem.where({ memberId: member.id })).toHaveLength(0);
                expect(await Payment.where({ organizationId: organization.id })).toHaveLength(0);

                await group.refresh();
                expect(group.settings.reservedMembers).toBe(0);
            }

            test.each([
                ['the connection closed', 'disconnected'],
                ['it waited too long in the queue', 'unavailable'],
            ])('A checkout is refused when %s', async (_, outcome) => {
                await withApplicationMetrics(async (collect) => {
                    const socket = { destroyed: false };
                    const { organization, group, member, response, releaseQueue } =
                        await startQueuedCheckout({ socket });

                    if (outcome === 'disconnected') {
                        socket.destroyed = true;
                    } else {
                        const now = Date.now.bind(Date);
                        vitest.spyOn(Date, 'now').mockImplementation(() => now() + 35_000);
                    }
                    await releaseQueue();

                    await expect(response).rejects.toThrow(STExpect.errorWithCode('too_busy'));
                    await expectNothingCreated({ organization, group, member });
                    const outcomes = (await collect()).find(
                        (metric) => metric.descriptor.name === 'stamhoofd.checkout.outcomes',
                    );
                    expect(outcomes?.dataPoints).toEqual([
                        expect.objectContaining({
                            attributes: { flow: 'registration', outcome },
                            value: 1,
                        }),
                    ]);
                });
            });

            test('A checkout that waited briefly in the queue is handled normally', async () => {
                const socket = { destroyed: false };
                const { response, releaseQueue } = await startQueuedCheckout({ socket });

                await releaseQueue();

                const { body } = await response;
                expect(body.paymentUrl).toMatch(/payconiq-checkout\.test/);
                expect(body.registrations).toHaveLength(1);
            });

            /**
             * Keeps the checkout queue of the organization busy until the afterEach releases it.
             */
            function blockQueue(organization: Organization) {
                const released = new Promise<void>((resolve) => {
                    unblockQueue = resolve;
                });
                void QueueHandler.schedule({
                    queue: 'register-members',
                    id: organization.id,
                    handler: () => released,
                });
            }

            test('Checkouts that wait for the queue together are reserved in one batch', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 2,
                }).create();
                const users = await initUsers({ organization, amount: 6 });
                const reserveBatch = vitest.spyOn(
                    RegisterMembersEndpoint.prototype as unknown as {
                        reserveBatch: () => Promise<void>;
                    },
                    'reserveBatch',
                );

                blockQueue(organization);
                const responses = users.map(({ member, token }) =>
                    post(
                        buildBody({
                            organization,
                            group,
                            member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                        organization,
                        token,
                    ),
                );
                await vitest.waitFor(() =>
                    expect(
                        RegisterMembersEndpoint.waitingReservations.get(organization.id),
                    ).toHaveLength(6),
                );
                unblockQueue?.();
                const results = await Promise.allSettled(responses);

                expect(reserveBatch).toHaveBeenCalledTimes(1);
                expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
                for (const result of results.filter((r) => r.status === 'rejected')) {
                    expect(() => {
                        throw result.reason;
                    }).toThrow(STExpect.errorWithCode('maximum_reached'));
                }

                await QueueHandler.awaitAll();
                await group.refresh();
                expect(
                    StockReservation.getAmount('GroupPrice', null, group.stockReservations),
                ).toBe(2);
                expect(group.settings.registeredMembers).toBe(2);
            });

            /**
             * Starts checkouts while the queue is busy, and waits until they all joined the next batch.
             */
            async function checkoutInOneBatch(
                organization: Organization,
                requests: Request[],
                { beforeRelease }: { beforeRelease?: () => void | Promise<void> } = {},
            ): Promise<PromiseSettledResult<unknown>[]> {
                blockQueue(organization);
                const responses = requests.map((request) => testServer.test(endpoint, request));
                await vitest.waitFor(() =>
                    expect(
                        RegisterMembersEndpoint.waitingReservations.get(organization.id),
                    ).toHaveLength(requests.length),
                );
                await beforeRelease?.();
                unblockQueue?.();
                return await Promise.allSettled(responses);
            }

            function codes(results: PromiseSettledResult<unknown>[]) {
                return results
                    .map((r) =>
                        r.status === 'fulfilled' ? 'ok' : (r.reason as { code: string }).code,
                    )
                    .sort();
            }

            test('A checkout is refused when the price changed while it waited in the queue', async () => {
                const { organization } = await initOrganization();
                await initPayconiq({ organization });
                const group = await new GroupFactory({
                    organization,
                    price: 1500,
                    maxMembers: 5,
                }).create();
                const [first] = await initUsers({ organization, amount: 1 });

                const results = await checkoutInOneBatch(
                    organization,
                    [
                        buildRequest(
                            organization,
                            first.token,
                            buildBody({
                                organization,
                                group,
                                member: first.member,
                                paymentMethod: PaymentMethod.Payconiq,
                            }),
                        ),
                    ],
                    {
                        beforeRelease: async () => {
                            // An administrator changes the price
                            group.settings.prices[0].price.price = 2000;
                            await group.save();
                        },
                    },
                );
                expect(codes(results)).toEqual(['changed_price']);
                expect(await Registration.where({ groupId: group.id })).toHaveLength(0);
            });

            test('A batch never uses more than the stock of a limited price', async () => {
                const { organization } = await initOrganization();
                const { group, limitedPrice } = await initGroupWithLimitedPrice({
                    organization,
                    stock: 2,
                    price: 0,
                });
                const users = await initUsers({ organization, amount: 4 });

                const results = await checkoutInOneBatch(
                    organization,
                    users.map(({ member, token }) =>
                        buildRequest(
                            organization,
                            token,
                            buildBody({
                                organization,
                                group,
                                member,
                                groupPrice: limitedPrice,
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                        ),
                    ),
                );
                expect(codes(results)).toEqual(['ok', 'ok', 'stock_empty', 'stock_empty']);

                await QueueHandler.awaitAll();
                await group.refresh();
                expect(
                    StockReservation.getAmount(
                        'GroupPrice',
                        limitedPrice.id,
                        group.stockReservations,
                    ),
                ).toBe(2);
            });

            test('A batch never uses more than the stock of a limited option', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({ organization, price: 0 }).create();
                const option = GroupOption.create({
                    name: 'option 1',
                    stock: 3,
                    maximum: 2,
                    allowAmount: true,
                    price: ReduceablePrice.create({ price: 0 }),
                });
                const optionMenu = GroupOptionMenu.create({
                    name: 'option menu 1',
                    multipleChoice: true,
                    options: [option],
                });
                group.settings.optionMenus = [optionMenu];
                await group.save();
                const users = await initUsers({ organization, amount: 3 });

                const results = await checkoutInOneBatch(
                    organization,
                    users.map(({ member, token }) => {
                        const body = buildBody({
                            organization,
                            group,
                            member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        });
                        body.cart.items[0].options = [
                            RegisterItemOption.create({ option, optionMenu, amount: 2 }),
                        ];
                        return buildRequest(organization, token, body);
                    }),
                );
                expect(codes(results)).toEqual(['ok', 'stock_empty', 'stock_empty']);

                await QueueHandler.awaitAll();
                await group.refresh();
                expect(
                    StockReservation.getAmount('GroupOption', option.id, group.stockReservations),
                ).toBe(2);
            });

            test('A checkout that is refused in a batch does not affect the others', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 3 });
                const requests = users.map(({ member, token }) =>
                    buildRequest(
                        organization,
                        token,
                        buildBody({
                            organization,
                            group,
                            member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                    ),
                );

                // The client of the second checkout gives up while it waits
                const socket = { destroyed: false };
                requests[1].request = { socket } as IncomingMessage;
                const results = await checkoutInOneBatch(organization, requests, {
                    beforeRelease: () => {
                        socket.destroyed = true;
                    },
                });

                expect(codes(results)).toEqual(['ok', 'ok', 'too_busy']);
                const registrations = await Registration.where({ groupId: group.id });
                expect(registrations.map((r) => r.memberId).sort()).toEqual(
                    [users[0].member.id, users[2].member.id].sort(),
                );
            });

            test('A batch reserves the stock of all its checkouts with one update of the group', async () => {
                const { organization } = await initOrganization();
                await initPayconiq({ organization });
                const group = await new GroupFactory({
                    organization,
                    price: 1500,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 3 });
                const updateStockReservations = vitest.spyOn(Group, 'updateStockReservations');

                const results = await checkoutInOneBatch(
                    organization,
                    users.map(({ member, token }) =>
                        buildRequest(
                            organization,
                            token,
                            buildBody({
                                organization,
                                group,
                                member,
                                paymentMethod: PaymentMethod.Payconiq,
                            }),
                        ),
                    ),
                );
                expect(codes(results)).toEqual(['ok', 'ok', 'ok']);

                await QueueHandler.awaitAll();
                expect(updateStockReservations).toHaveBeenCalledTimes(1);
                await group.refresh();
                expect(
                    StockReservation.getAmount('GroupPrice', null, group.stockReservations),
                ).toBe(3);
                for (const registration of await Registration.where({ groupId: group.id })) {
                    expect(registration.reservedUntil).not.toBeNull();
                    expect(
                        StockReservation.getAmount(
                            'Group',
                            group.id,
                            registration.stockReservations,
                        ),
                    ).toBe(1);
                }
            });

            test('A batch saves nothing when reserving the stock of the group fails', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 2 });
                vitest
                    .spyOn(Group, 'updateStockReservations')
                    .mockRejectedValueOnce(
                        new SimpleError({ code: 'group_update_failed', message: 'Failed' }),
                    );

                const results = await checkoutInOneBatch(
                    organization,
                    users.map(({ member, token }) =>
                        buildRequest(
                            organization,
                            token,
                            buildBody({
                                organization,
                                group,
                                member,
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                        ),
                    ),
                );
                expect(codes(results)).toEqual(['group_update_failed', 'group_update_failed']);

                await QueueHandler.awaitAll();
                expect(await Registration.where({ groupId: group.id })).toHaveLength(0);
                await group.refresh();
                expect(
                    StockReservation.getAmount('GroupPrice', null, group.stockReservations),
                ).toBe(0);
            });

            test('A batch frees the groups it already updated when updating another group fails', async () => {
                const { organization } = await initOrganization();
                const firstGroup = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const secondGroup = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 2 });

                const updateStockReservations = Group.updateStockReservations.bind(Group);
                vitest
                    .spyOn(Group, 'updateStockReservations')
                    .mockImplementation(async (groupId, changes) => {
                        if (groupId === secondGroup.id) {
                            throw new SimpleError({
                                code: 'group_update_failed',
                                message: 'Failed',
                            });
                        }
                        return await updateStockReservations(groupId, changes);
                    });

                const results = await checkoutInOneBatch(organization, [
                    buildRequest(
                        organization,
                        users[0].token,
                        buildBody({
                            organization,
                            group: firstGroup,
                            member: users[0].member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                    ),
                    buildRequest(
                        organization,
                        users[1].token,
                        buildBody({
                            organization,
                            group: secondGroup,
                            member: users[1].member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                    ),
                ]);
                expect(codes(results)).toEqual(['group_update_failed', 'group_update_failed']);

                await QueueHandler.awaitAll();
                for (const group of [firstGroup, secondGroup]) {
                    expect(await Registration.where({ groupId: group.id })).toHaveLength(0);
                    await group.refresh();
                    expect(
                        StockReservation.getAmount('GroupPrice', null, group.stockReservations),
                    ).toBe(0);
                }
            });

            test('A checkout in a batch that fails to save does not affect the others', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 3 });

                // Saving the reservation of the second member fails
                const save = Registration.prototype.save;
                vitest.spyOn(Registration.prototype, 'save').mockImplementation(async function (
                    this: Registration,
                ) {
                    if (this.memberId === users[1].member.id && this.reservedUntil !== null) {
                        throw new SimpleError({ code: 'save_failed', message: 'Save failed' });
                    }
                    return await save.call(this);
                });

                const results = await checkoutInOneBatch(
                    organization,
                    users.map(({ member, token }) =>
                        buildRequest(
                            organization,
                            token,
                            buildBody({
                                organization,
                                group,
                                member,
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                        ),
                    ),
                );
                expect(codes(results)).toEqual(['ok', 'ok', 'save_failed']);

                await QueueHandler.awaitAll();
                await group.refresh();
                expect(
                    StockReservation.getAmount('GroupPrice', null, group.stockReservations),
                ).toBe(2);
            });

            test('Each checkout in a batch is saved in the context of its own request', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 2 });

                // Who the audit logs of the saved registrations would be attributed to
                const prototype = RegisterMembersEndpoint.prototype as unknown as {
                    reserve: (
                        prepared: { body: IDRegisterCheckout },
                        ...rest: unknown[]
                    ) => Promise<unknown>;
                };
                const reserve = prototype.reserve;
                const savedBy = new Map<string, string | undefined>();
                vitest.spyOn(prototype, 'reserve').mockImplementation(async function (
                    this: unknown,
                    prepared,
                    ...rest
                ) {
                    savedBy.set(prepared.body.memberIds[0], Context.user?.id);
                    return await reserve.call(this, prepared, ...rest);
                });

                const results = await checkoutInOneBatch(
                    organization,
                    users.map(({ member, token }) =>
                        buildRequest(
                            organization,
                            token,
                            buildBody({
                                organization,
                                group,
                                member,
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                        ),
                    ),
                );
                expect(codes(results)).toEqual(['ok', 'ok']);
                for (const { member, token } of users) {
                    expect(savedBy.get(member.id)).toBe(token.userId);
                }
            });

            test('The groups of a batch never include private settings, even when the scheduling user can see them', async () => {
                // An administrator registering their own member (not as the organization) goes through the queue
                const { organization, member, token } = await initData({
                    permissionLevel: PermissionLevel.Full,
                    linkMembersToUser: true,
                });
                const waitingList = await new GroupFactory({
                    organization,
                    type: GroupType.WaitingList,
                }).create();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                    waitingListId: waitingList.id,
                }).create();

                type ValidatedGroup = {
                    privateSettings: unknown;
                    waitingList: { privateSettings: unknown } | null;
                };
                const validatedGroups: ValidatedGroup[] = [];
                const prototype = RegisterMembersEndpoint.prototype as unknown as {
                    validateCurrentGroups: (prepared: unknown, groups: ValidatedGroup[]) => void;
                };
                const validateCurrentGroups = prototype.validateCurrentGroups;
                vitest.spyOn(prototype, 'validateCurrentGroups').mockImplementation(function (
                    this: unknown,
                    prepared,
                    groups,
                ) {
                    validatedGroups.push(...groups);
                    validateCurrentGroups.call(this, prepared, groups);
                });

                await post(
                    buildBody({
                        organization,
                        group,
                        member,
                        paymentMethod: PaymentMethod.PointOfSale,
                    }),
                    organization,
                    token,
                );

                expect(validatedGroups).toHaveLength(1);
                expect(validatedGroups[0].privateSettings).toBeNull();
                expect(validatedGroups[0].waitingList).not.toBeNull();
                expect(validatedGroups[0].waitingList?.privateSettings).toBeNull();
            });

            test('A full batch makes the next checkouts wait for a new batch', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 5,
                }).create();
                const users = await initUsers({ organization, amount: 3 });
                const reserveBatch = vitest.spyOn(
                    RegisterMembersEndpoint.prototype as unknown as {
                        reserveBatch: () => Promise<void>;
                    },
                    'reserveBatch',
                );
                vitest.spyOn(RegisterMembersEndpoint, 'maxBatchSize', 'get').mockReturnValue(2);

                blockQueue(organization);
                const responses = users.map(({ member, token }) =>
                    post(
                        buildBody({
                            organization,
                            group,
                            member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                        organization,
                        token,
                    ),
                );
                await vitest.waitFor(() =>
                    expect(
                        QueueHandler.getSize({ queue: 'register-members', id: organization.id }),
                    ).toBe(3),
                );
                unblockQueue?.();

                expect(codes(await Promise.allSettled(responses))).toEqual(['ok', 'ok', 'ok']);
                expect(reserveBatch).toHaveBeenCalledTimes(2);
                expect(
                    RegisterMembersEndpoint.waitingReservations.get(organization.id),
                ).toBeUndefined();
            });

            test('A checkout for a full group is refused without waiting in the queue', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 1,
                }).create();
                const [first, second] = await initUsers({ organization, amount: 2 });
                await post(
                    buildBody({
                        organization,
                        group,
                        member: first.member,
                        paymentMethod: PaymentMethod.PointOfSale,
                    }),
                    organization,
                    first.token,
                );

                blockQueue(organization);
                await expect(
                    withinSeconds(
                        post(
                            buildBody({
                                organization,
                                group,
                                member: second.member,
                                paymentMethod: PaymentMethod.PointOfSale,
                            }),
                            organization,
                            second.token,
                        ),
                    ),
                ).rejects.toThrow(STExpect.errorWithCode('maximum_reached'));
                expect(await Registration.where({ groupId: group.id })).toHaveLength(1);
            });

            test('A registration by an administrator does not wait in the queue', async () => {
                const { organization, member, group, groupPrice, token } = await initData({
                    permissionLevel: PermissionLevel.Full,
                    linkMembersToUser: false,
                });
                const body = buildBody({
                    organization,
                    group,
                    member,
                    paymentMethod: PaymentMethod.PointOfSale,
                    groupPrice,
                });
                body.asOrganizationId = organization.id;

                // The group has a limited price stock, but administrators can exceed it
                blockQueue(organization);
                const response = await withinSeconds(post(body, organization, token));
                expect(response.body.registrations[0].registeredAt).not.toBeNull();
            });

            test('A checkout without the queue is refused when the client closed the connection', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({ organization, price: 0 }).create();
                const [first] = await initUsers({ organization, amount: 1 });

                const request = Request.buildJson(
                    'POST',
                    baseUrl,
                    organization.getApiHost(),
                    buildBody({
                        organization,
                        group,
                        member: first.member,
                        paymentMethod: PaymentMethod.PointOfSale,
                    }),
                );
                request.headers.authorization = 'Bearer ' + first.token.accessToken;
                request.request = { socket: { destroyed: true } } as IncomingMessage;

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    STExpect.errorWithCode('too_busy'),
                );
                expect(await Registration.where({ groupId: group.id })).toHaveLength(0);
            });

            test('The time to prepare a large checkout does not count as waiting in the queue', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({
                    organization,
                    price: 0,
                    maxMembers: 10,
                }).create();
                const [first] = await initUsers({ organization, amount: 1 });

                // Loading the members takes very long
                const load = Member.getMembersWithRegistrationForUser.bind(Member);
                vitest
                    .spyOn(Member, 'getMembersWithRegistrationForUser')
                    .mockImplementationOnce(async (...args) => {
                        const members = await load(...args);
                        const now = Date.now.bind(Date);
                        vitest.spyOn(Date, 'now').mockImplementation(() => now() + 35_000);
                        return members;
                    });

                const response = await post(
                    buildBody({
                        organization,
                        group,
                        member: first.member,
                        paymentMethod: PaymentMethod.PointOfSale,
                    }),
                    organization,
                    first.token,
                );
                expect(response.body.registrations[0].registeredAt).not.toBeNull();
            });

            test('A checkout for a group without limits does not wait in the queue', async () => {
                const { organization } = await initOrganization();
                const group = await new GroupFactory({ organization, price: 0 }).create();
                const [first] = await initUsers({ organization, amount: 1 });

                blockQueue(organization);
                const response = await withinSeconds(
                    post(
                        buildBody({
                            organization,
                            group,
                            member: first.member,
                            paymentMethod: PaymentMethod.PointOfSale,
                        }),
                        organization,
                        first.token,
                    ),
                );
                expect(response.body.registrations[0].registeredAt).not.toBeNull();
            });
        });
    });
});
