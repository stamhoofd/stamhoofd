import { Group } from '../../Group.js';
import { GroupOption, GroupOptionMenu, GroupPrice, GroupSettings } from '../../GroupSettings.js';
import { GroupType } from '../../GroupType.js';
import { NamedObject } from '../../NamedObject.js';
import { Organization } from '../../Organization.js';
import { Platform } from '../../Platform.js';
import { OrganizationRegistrationPeriod, RegistrationPeriod } from '../../RegistrationPeriod.js';
import { TranslatedString } from '../../TranslatedString.js';
import { MemberDetails } from '../MemberDetails.js';
import { MembersBlob, MemberWithRegistrationsBlob } from '../MemberWithRegistrationsBlob.js';
import { PlatformFamily } from '../PlatformMember.js';
import { Registration } from '../Registration.js';
import { InvitationGroupData, MemberRegistrationInvitation } from '../RegistrationInvitation.js';
import { RegisterItem } from './RegisterItem.js';
import { RegistrationWithPlatformMember } from './RegistrationWithPlatformMember.js';

describe('Unit.RegisterItem', () => {
    it('group without restrictions should be valid', () => {
        const blob = MembersBlob.create({
            members: [
                MemberWithRegistrationsBlob.create({
                    details: MemberDetails.create({
                        firstName: 'John',
                        lastName: 'Doe',
                    }),
                }),
            ],
        });
        const period = RegistrationPeriod.create({});
        const organization = Organization.create({
            period: OrganizationRegistrationPeriod.create({
                period,
            }),
        });
        const group = Group.create({
            organizationId: organization.id,
            periodId: period.id,
        });
        const family = PlatformFamily.create(blob, { platform: Platform.create({}) });
        const member = family.members[0];
        const item = RegisterItem.defaultFor(member, group, organization);

        expect(() => item.validate()).not.toThrow();
    });

    describe('requireDefaultAgeGroupIds', () => {
        it('should be invalid if no registrations', () => {
            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                    }),
                ],
            });
            const period = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const group = Group.create({
                organizationId: organization.id,
                periodId: period.id,
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    requireDefaultAgeGroupIds: ['default-age-group'],
                }),
            });
            const family = PlatformFamily.create(blob, { platform: Platform.create({}) });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).toThrow('Not matching: requireDefaultAgeGroupIds');
        });

        it('should be valid if it has default age group registration', () => {
            const period = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const defaultAgeGroup = Group.create({
                organizationId: organization.id,
                periodId: period.id,
                defaultAgeGroupId: 'default-age-group',
            });

            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [
                            Registration.create({
                                organizationId: organization.id,
                                group: defaultAgeGroup,
                                groupPrice: defaultAgeGroup.settings.prices[0],
                                registeredAt: new Date(),
                            }),
                        ],
                    }),
                ],
            });
            const group = Group.create({
                organizationId: organization.id,
                periodId: period.id,
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    requireDefaultAgeGroupIds: ['default-age-group'],
                }),
            });
            const family = PlatformFamily.create(blob, { platform: Platform.create({}) });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).not.toThrow();
        });

        it('should be invalid if registration was previous period', () => {
            const period = RegistrationPeriod.create({});
            const previousPeriod = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const defaultAgeGroup = Group.create({
                organizationId: organization.id,
                periodId: previousPeriod.id,
                defaultAgeGroupId: 'default-age-group',
            });

            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [
                            Registration.create({
                                organizationId: organization.id,
                                group: defaultAgeGroup,
                                groupPrice: defaultAgeGroup.settings.prices[0],
                                registeredAt: new Date(),
                            }),
                        ],
                    }),
                ],
            });
            const group = Group.create({
                organizationId: organization.id,
                periodId: period.id,
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    requireDefaultAgeGroupIds: ['default-age-group'],
                }),
            });
            const family = PlatformFamily.create(blob, { platform: Platform.create({}) });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).toThrow('Not matching: requireDefaultAgeGroupIds');
        });

        it('should be valid if registration is different period but it is the active period', () => {
            const period = RegistrationPeriod.create({});
            const previousPeriod = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period: previousPeriod, // This is the active period
                }),
            });
            const platform = Platform.create({
                period: previousPeriod, // This is the active period
            });
            const defaultAgeGroup = Group.create({
                organizationId: organization.id,
                periodId: previousPeriod.id,
                defaultAgeGroupId: 'default-age-group',
            });

            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [
                            Registration.create({
                                organizationId: organization.id,
                                group: defaultAgeGroup,
                                groupPrice: defaultAgeGroup.settings.prices[0],
                                registeredAt: new Date(),
                            }),
                        ],
                    }),
                ],
            });
            const group = Group.create({
                type: GroupType.EventRegistration,
                organizationId: organization.id,
                periodId: period.id, // This is already on the next period
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    requireDefaultAgeGroupIds: ['default-age-group'],
                    period: period, // This cache is required to know whether the group should be locked or not
                }),
            });
            const family = PlatformFamily.create(blob, { platform });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).not.toThrow();
        });
    });

    describe('periods', () => {
        it('cannot register for a locked period', () => {
            const period = RegistrationPeriod.create({
                locked: true,
            });
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const platform = Platform.create({
                period,
            });
            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [],
                    }),
                ],
            });
            const group = Group.create({
                type: GroupType.EventRegistration,
                organizationId: organization.id,
                periodId: period.id, // This is already on the next period
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    period: period, // This cache is required to know whether the group should be locked or not
                }),
            });
            const family = PlatformFamily.create(blob, { platform });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).toThrow('Locked period');
        });

        it('can register for a future unlocked period if not a membership group', () => {
            const period = RegistrationPeriod.create({
                locked: true,
            });
            const futurePeriod = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const platform = Platform.create({
                period,
            });
            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [],
                    }),
                ],
            });
            const group = Group.create({
                type: GroupType.EventRegistration,
                organizationId: organization.id,
                periodId: futurePeriod.id, // This is already on the next period
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    period: futurePeriod, // This cache is required to know whether the group should be locked or not
                }),
            });
            const family = PlatformFamily.create(blob, { platform });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).not.toThrow();
        });

        it('cannot register for a future locked period if not a membership group', () => {
            const period = RegistrationPeriod.create({
                locked: true,
            });
            const futurePeriod = RegistrationPeriod.create({
                locked: true,
            });
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const platform = Platform.create({
                period,
            });
            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [],
                    }),
                ],
            });
            const group = Group.create({
                type: GroupType.EventRegistration,
                organizationId: organization.id,
                periodId: futurePeriod.id, // This is already on the next period
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    period: futurePeriod, // This cache is required to know whether the group should be locked or not
                }),
            });
            const family = PlatformFamily.create(blob, { platform });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).toThrow('Locked period');
        });

        it('cannot register for a future unlocked period if a membership group', () => {
            const period = RegistrationPeriod.create({
                locked: true,
            });
            const futurePeriod = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const platform = Platform.create({
                period,
            });
            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: [],
                    }),
                ],
            });
            const group = Group.create({
                type: GroupType.Membership,
                organizationId: organization.id,
                periodId: futurePeriod.id, // This is already on the next period
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    period: futurePeriod, // This cache is required to know whether the group should be locked or not
                }),
            });
            const family = PlatformFamily.create(blob, { platform });
            const member = family.members[0];
            const item = RegisterItem.defaultFor(member, group, organization);

            expect(() => item.validate()).toThrow('Different period');
        });
    });

    describe('choices', () => {
        function createItem(settings: {
            prices?: GroupPrice[];
            optionMenus?: GroupOptionMenu[];
            registrations?: Registration[];
        }) {
            const blob = MembersBlob.create({
                members: [
                    MemberWithRegistrationsBlob.create({
                        details: MemberDetails.create({
                            firstName: 'John',
                            lastName: 'Doe',
                        }),
                        registrations: settings.registrations ?? [],
                    }),
                ],
            });
            const period = RegistrationPeriod.create({});
            const organization = Organization.create({
                period: OrganizationRegistrationPeriod.create({
                    period,
                }),
            });
            const group = Group.create({
                organizationId: organization.id,
                periodId: period.id,
                settings: GroupSettings.create({
                    name: new TranslatedString('name'),
                    prices: settings.prices ?? [
                        GroupPrice.create({ name: new TranslatedString('Standaard') }),
                    ],
                    optionMenus: settings.optionMenus ?? [],
                }),
            });
            const family = PlatformFamily.create(blob, { platform: Platform.create({}) });
            return RegisterItem.defaultFor(family.members[0], group, organization);
        }

        function createPrices() {
            return [
                GroupPrice.create({ name: new TranslatedString('Eerste kind') }),
                GroupPrice.create({ name: new TranslatedString('Tweede kind') }),
            ];
        }

        function createMenu(name: string, options: Partial<GroupOptionMenu> = {}) {
            return GroupOptionMenu.create({
                name,
                options: [GroupOption.create({ name: 'Ja' }), GroupOption.create({ name: 'Nee' })],
                ...options,
            });
        }

        describe('price group restrictions', () => {
            function registrationInGroup(groupId: string) {
                return Registration.create({
                    group: Group.create({ id: groupId }),
                    groupPrice: GroupPrice.create({}),
                    organizationId: 'organization',
                    registeredAt: new Date(),
                });
            }

            function createRestrictedPrice() {
                return GroupPrice.create({
                    groups: [NamedObject.create({ id: 'required-group', name: 'Kapoenen' })],
                });
            }

            test.each([
                ['null', null],
                ['empty', []],
            ])('keeps a price unrestricted when its group restriction is %s', (_label, groups) => {
                const price = GroupPrice.create({ groups });
                const item = createItem({ prices: [price] });

                expect(item.getFilteredPrices()).toEqual([price]);
            });

            it('excludes a restricted price when the member has no matching registration', () => {
                const restrictedPrice = GroupPrice.create({
                    groups: [NamedObject.create({ id: 'required-group' })],
                });
                const unrestrictedPrice = GroupPrice.create({});
                const item = createItem({ prices: [restrictedPrice, unrestrictedPrice] });

                expect(item.getFilteredPrices()).toEqual([unrestrictedPrice]);
            });

            it('allows a restricted price when the member is registered in any required group', () => {
                const restrictedPrice = GroupPrice.create({
                    groups: [
                        NamedObject.create({ id: 'other-group' }),
                        NamedObject.create({ id: 'registered-group' }),
                    ],
                });
                const item = createItem({
                    prices: [restrictedPrice],
                    registrations: [registrationInGroup('registered-group')],
                });

                expect(item.getFilteredPrices()).toContain(restrictedPrice);
            });

            it('rejects a submitted restricted price when the member is not registered in a required group', () => {
                const restrictedPrice = GroupPrice.create({
                    groups: [NamedObject.create({ id: 'required-group' })],
                });
                const item = createItem({ prices: [restrictedPrice] });
                item.groupPrice = restrictedPrice;

                expect(() => item.validate()).toThrow(
                    'GroupPrice is not available for this member',
                );
            });

            it('accepts a submitted restricted price when the member is registered in a required group', () => {
                const restrictedPrice = GroupPrice.create({
                    groups: [NamedObject.create({ id: 'required-group' })],
                });
                const item = createItem({
                    prices: [restrictedPrice],
                    registrations: [registrationInGroup('required-group')],
                });

                expect(() => item.validate()).not.toThrow();
            });

            it('returns no prices when every price requires a group the member is not registered in', () => {
                const item = createItem({ prices: [createRestrictedPrice()] });

                expect(item.getFilteredPrices()).toEqual([]);
                expect(() => item.validate()).toThrow(
                    'GroupPrice is not available for this member',
                );
            });

            it('keeps a selected price visible after it became unavailable, so another one can be chosen', () => {
                const restrictedPrice = createRestrictedPrice();
                const availablePrice = GroupPrice.create({});
                const item = createItem({ prices: [restrictedPrice, availablePrice] });
                item.groupPrice = restrictedPrice;

                expect(item.getFilteredPrices()).toEqual([restrictedPrice, availablePrice]);
                expect(() => item.validate()).toThrow(
                    'GroupPrice is not available for this member',
                );
            });

            it.each([
                { label: 'deactivated', data: { deactivatedAt: new Date() } },
                { label: 'not yet registered', data: { registeredAt: null } },
            ])('ignores a $label registration in a required group', ({ data }) => {
                const item = createItem({
                    prices: [createRestrictedPrice()],
                    registrations: [registrationInGroup('required-group').patch(data)],
                });

                expect(item.getFilteredPrices()).toEqual([]);
            });

            it('warns admins when the registration in the required group will be replaced', () => {
                const registration = registrationInGroup('required-group');
                const restrictedPrice = createRestrictedPrice();
                const item = createItem({
                    prices: [restrictedPrice],
                    registrations: [registration],
                });
                item.checkout.asOrganizationId = item.organization.id;
                item.checkout.setDefaultOrganization(item.organization);
                registration.memberId = item.member.id;
                registration.group.organizationId = item.organization.id;
                registration.group.periodId = item.group.periodId;
                expect(item.validationWarning).toBeNull();

                item.replaceRegistrations = [
                    new RegistrationWithPlatformMember({ registration, member: item.member }),
                ];
                expect(item.validationError).toBeNull();
                expect(item.getPriceGroupsError()).not.toBeNull();
                expect(item.validationWarning).toBe(item.getPriceGroupsError());
            });

            it('allows a restricted price as long as a required group of the same member is in the cart', () => {
                const restrictedPrice = createRestrictedPrice();
                const item = createItem({ prices: [restrictedPrice] });
                const requiredGroup = Group.create({
                    id: 'required-group',
                    organizationId: item.organization.id,
                    periodId: item.group.periodId,
                    settings: GroupSettings.create({ prices: [GroupPrice.create({})] }),
                });
                const cart = item.checkout.cart;
                cart.items.push(
                    RegisterItem.defaultFor(item.member, requiredGroup, item.organization),
                );
                item.groupPrice = restrictedPrice;

                expect(item.getFilteredPrices()).toEqual([restrictedPrice]);
                expect(() => item.validate()).not.toThrow();

                cart.items.pop();
                expect(() => item.validate()).toThrow(
                    'GroupPrice is not available for this member',
                );
            });

            it('allows admins to choose a restricted price, with a warning', () => {
                const restrictedPrice = createRestrictedPrice();
                const availablePrice = GroupPrice.create({});
                const item = createItem({ prices: [availablePrice, restrictedPrice] });
                item.checkout.asOrganizationId = item.organization.id;
                item.checkout.setDefaultOrganization(item.organization);

                expect(item.getFilteredPrices()).toEqual([availablePrice, restrictedPrice]);
                expect(item.validationWarning).toBeNull();

                item.groupPrice = restrictedPrice;
                expect(item.validationError).toBeNull();
                expect(item.validationWarning).not.toBeNull();
            });

            it('does not select a restricted price by default for admins', () => {
                const restrictedPrice = createRestrictedPrice();
                const availablePrice = GroupPrice.create({});
                const { member, group, organization, checkout } = createItem({
                    prices: [restrictedPrice, availablePrice],
                });
                checkout.asOrganizationId = organization.id;
                checkout.setDefaultOrganization(organization);

                const item = RegisterItem.defaultFor(member, group, organization);
                expect(item.getFilteredPrices()).toEqual([restrictedPrice, availablePrice]);
                expect(item.groupPrice).toEqual(availablePrice);
            });

            it.each([
                { label: 'restricted', data: { groups: [NamedObject.create({ id: 'other' })] } },
                { label: 'hidden', data: { hidden: true } },
            ])(
                'selects the only $label price once the checkout becomes an admin checkout',
                ({ data }) => {
                    const price = GroupPrice.create(data);
                    const item = createItem({ prices: [price] });
                    expect(item.groupPrice.id).toBe('');

                    item.checkout.asOrganizationId = item.organization.id;
                    item.checkout.setDefaultOrganization(item.organization);

                    expect(item.validationError).toBeNull();
                    expect(item.groupPrice).toEqual(price);
                },
            );

            it('does not give invited members access to a restricted price', () => {
                const restrictedPrice = createRestrictedPrice();
                const item = createItem({ prices: [restrictedPrice, GroupPrice.create({})] });
                item.member.member.registrationInvitations = [
                    MemberRegistrationInvitation.create({
                        group: InvitationGroupData.create({
                            id: item.group.id,
                            name: item.group.settings.name,
                            type: item.group.type,
                            periodId: item.group.periodId,
                        }),
                        organizationId: item.organization.id,
                    }),
                ];
                expect(item.isInvited()).toBe(true);
                expect(() => item.validate()).not.toThrow();

                item.groupPrice = restrictedPrice;
                expect(() => item.validate()).toThrow(
                    'GroupPrice is not available for this member',
                );

                item.member.member.registrations = [registrationInGroup('required-group')];
                expect(() => item.validate()).not.toThrow();

                // Admins only get a warning
                item.member.member.registrations = [];
                item.checkout.asOrganizationId = item.organization.id;
                item.checkout.setDefaultOrganization(item.organization);
                expect(item.validationError).toBeNull();
                expect(item.validationWarning).toBe(item.getPriceGroupsError());
            });

            it('does not offer the waiting list when the member can not choose any price', () => {
                const item = createItem({ prices: [createRestrictedPrice()] });
                item.group.waitingList = Group.create({
                    organizationId: item.organization.id,
                    periodId: item.group.periodId,
                    type: GroupType.WaitingList,
                    settings: GroupSettings.create({ prices: [GroupPrice.create({})] }),
                });
                expect(item.validationErrorForWaitingList).toBe(item.getPriceGroupsError());

                item.member.member.registrations = [registrationInGroup('required-group')];
                expect(item.validationErrorForWaitingList).toBeNull();
            });

            it('mentions that a member is already registered before the required groups', () => {
                const registration = registrationInGroup('event');
                const item = createItem({
                    prices: [createRestrictedPrice()],
                    registrations: [registration],
                });
                registration.group = item.group;

                expect(() => item.validate()).toThrow('Already registered');
            });

            it('mentions the price in the description when the member can only choose one of the prices', () => {
                const availablePrice = GroupPrice.create({
                    name: new TranslatedString('Niet-leden'),
                });
                const item = createItem({ prices: [createRestrictedPrice(), availablePrice] });

                expect(item.getFilteredPrices()).toEqual([availablePrice]);
                expect(item.getDescription()).toContain('Niet-leden');
            });
        });

        it('has no choices with one price and no menus', () => {
            const item = createItem({});
            expect(item.hasChoices).toBe(false);
            expect(item.getSingleChoice()).toBeNull();
        });

        it('has no choices with a single choice menu that has one option', () => {
            const item = createItem({
                optionMenus: [createMenu('Bus', { options: [GroupOption.create({ name: 'Ja' })] })],
            });
            expect(item.hasChoices).toBe(false);
            expect(item.getSingleChoice()).toBeNull();
        });

        it('returns the prices as single choice', () => {
            const prices = createPrices();
            const item = createItem({ prices });
            expect(item.hasChoices).toBe(true);
            expect(item.getSingleChoice()).toEqual({ type: 'price', prices });
            expect(item.getDescription()).toBe('Eerste kind');
            expect(item.getDescription({ excludeSingleChoice: true })).toBe('');
        });

        it('returns a single choice menu as single choice', () => {
            const menu = createMenu('Bus');
            const item = createItem({ optionMenus: [menu] });
            expect(item.hasChoices).toBe(true);
            expect(item.getSingleChoice()).toEqual({ type: 'option', menu, options: menu.options });
            expect(item.getDescription()).toBe('Bus: Ja');
            expect(item.getDescription({ excludeSingleChoice: true })).toBe('');
        });

        it('keeps the other menus in the description', () => {
            const menu = createMenu('Bus');
            const fixedMenu = createMenu('T-shirt', {
                options: [GroupOption.create({ name: 'M' })],
            });
            const item = createItem({ optionMenus: [menu, fixedMenu] });
            expect(item.getSingleChoice()).toEqual({ type: 'option', menu, options: menu.options });
            expect(item.getDescription({ excludeSingleChoice: true })).toBe('T-shirt: M');
        });

        it('has no single choice with prices and a menu', () => {
            const item = createItem({ prices: createPrices(), optionMenus: [createMenu('Bus')] });
            expect(item.hasChoices).toBe(true);
            expect(item.getSingleChoice()).toBeNull();
            expect(item.getDescription({ excludeSingleChoice: true })).toBe('Eerste kind\nBus: Ja');
        });

        it('has no single choice with a multiple choice menu', () => {
            const item = createItem({
                optionMenus: [createMenu('Extra', { multipleChoice: true })],
            });
            expect(item.hasChoices).toBe(true);
            expect(item.getSingleChoice()).toBeNull();
        });

        it('has no single choice when an option has an amount', () => {
            const item = createItem({
                optionMenus: [
                    createMenu('Maaltijden', {
                        options: [
                            GroupOption.create({ name: 'Geen' }),
                            GroupOption.create({ name: 'Broodjes', allowAmount: true }),
                        ],
                    }),
                ],
            });
            expect(item.hasChoices).toBe(true);
            expect(item.getSingleChoice()).toBeNull();
        });
    });
});
