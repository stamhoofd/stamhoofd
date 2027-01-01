import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import {
    Address,
    BalanceItemRelation,
    BalanceItemRelationType,
    BooleanStatus,
    EmergencyContact,
    File,
    Gender,
    Image,
    MemberDetails,
    NationalRegisterNumberOptOut,
    Parent,
    ReceivableBalanceType,
    RecordAnswer,
    RecordSettings,
    ReviewTime,
    ReviewTimes,
    TranslatedString,
    UitpasNumberDetails,
    UitpasSocialTariff,
    UitpasSocialTariffStatus,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { v4 as uuidv4 } from 'uuid';
import {
    BalanceItem,
    BalanceItemFactory,
    CachedBalance,
    Member,
    MemberFactory,
    MergedMember,
    OrganizationFactory,
} from '@stamhoofd/models';
import { TestUtils } from '@stamhoofd/test-utils';
import { BalanceItemService } from '../services/BalanceItemService.js';
import { mergeMemberDetails, mergeTwoMembers, selectBaseMember } from './MemberMerger.js';

describe('member merge', () => {
    describe('mergeMemberDetails', () => {
        describe('empty base details', () => {
            // #region arrange
            const m1 = new Member();
            const m2 = new Member();
            const d1Old = MemberDetails.create({
                firstName: ' ',
                lastName: '',
                birthDay: undefined,
                memberNumber: undefined,
                uitpasNumberDetails: undefined,
                email: ' ',
                phone: undefined,
                gender: Gender.Other,
                requiresFinancialSupport: undefined,
                dataPermissions: undefined,
                address: undefined,
                parents: [],
                emergencyContacts: [],
                reviewTimes: undefined,
                recordAnswers: undefined,
                unverifiedEmails: [],
                unverifiedPhones: [],
                unverifiedAddresses: [],
                notes: undefined,
            });

            const recordAnswer = RecordAnswer.create({
                settings: RecordSettings.create({
                    name: TranslatedString.create('answer1'),
                    required: true,
                    choices: [],
                }),
            });

            const d2Old = MemberDetails.create({
                firstName: 'John',
                lastName: 'Doe',
                birthDay: new Date(1990, 1, 1),
                memberNumber: '123',
                uitpasNumberDetails: UitpasNumberDetails.create({
                    uitpasNumber: '56',
                }),
                email: 'b7v2x@example.com',
                phone: '04863544',
                gender: Gender.Male,
                requiresFinancialSupport: BooleanStatus.create({ value: true }),
                dataPermissions: BooleanStatus.create({ value: true }),
                address: Address.create({
                    city: 'Amsterdam',
                    street: 'Mozartstraat',
                    number: '1',
                    postalCode: '1011AB',
                    country: Country.Netherlands,
                }),
                parents: [Parent.create({ firstName: 'John', lastName: 'Doe' })],
                emergencyContacts: [
                    EmergencyContact.create({
                        name: 'blabla',
                        title: 'title',
                        phone: '04863544654',
                    }),
                ],
                reviewTimes: ReviewTimes.create({
                    times: [
                        ReviewTime.create({
                            name: 'parents',
                            reviewedAt: new Date(2020, 1, 1),
                        }),
                        ReviewTime.create({
                            name: 'details',
                            reviewedAt: new Date(2021, 1, 1),
                        }),
                    ],
                }),
                recordAnswers: new Map([[recordAnswer.id, recordAnswer]]),
                unverifiedEmails: ['email1@test.be', 'email2@test.be'],
                unverifiedPhones: ['04863545', '04863546'],
                unverifiedAddresses: [
                    Address.create({
                        city: 'Amsterdam',
                        street: 'Mozartstraat',
                        number: '2',
                        postalCode: '1011AB',
                        country: Country.Netherlands,
                    }),
                ],
                notes: 'note1',
            });

            m1.details = d1Old.clone();
            m2.details = d2Old.clone();
            // #endregion

            // act
            let d1: MemberDetails;

            beforeAll(() => {
                mergeMemberDetails(m1, m2);
                d1 = m1.details;
            });

            // assert
            test('firstName', () => {
                expect(d1.firstName).toBe(d2Old.firstName);
            });

            test('lastName', () => {
                expect(d1.lastName).toBe(d2Old.lastName);
            });

            test('memberNumber', () => {
                expect(d1.memberNumber).toBe(d2Old.memberNumber);
            });

            test('uitpasNumber', () => {
                expect(d1.uitpasNumberDetails?.uitpasNumber).toBe(
                    d2Old.uitpasNumberDetails?.uitpasNumber,
                );
            });

            test('email', () => {
                expect(d1.email).toBe(d2Old.email);
                expect(d1.unverifiedEmails).not.toContain(d2Old.email);
            });

            test('phone', () => {
                expect(d1.phone).toBe(d2Old.phone);
                expect(d1.unverifiedPhones).not.toContain(d2Old.phone);
            });

            test('gender', () => {
                expect(d1.gender).toBe(d2Old.gender);
            });

            test('birthDay', () => {
                expect(d1.birthDay?.getTime() ?? -1).toBe(d2Old.birthDay?.getTime() ?? -1);
            });

            test('requires financial support', () => {
                expect(d1.requiresFinancialSupport?.date.getTime() ?? -1).toBe(
                    d2Old.requiresFinancialSupport?.date.getTime() ?? -1,
                );
            });

            test('data permissions', () => {
                expect(d1.dataPermissions?.date.getTime() ?? -1).toBe(
                    d2Old.dataPermissions?.date.getTime() ?? -1,
                );
            });

            test('address', () => {
                expect(d1.address?.id).toBe(d2Old.address?.id);
            });

            test('parents', () => {
                expect(d1.parents.length).toBe(d2Old.parents.length);
            });

            test('emergency contacts', () => {
                expect(d1.emergencyContacts.length).toBe(d2Old.emergencyContacts.length);
            });

            test('review times', () => {
                expect(d1.reviewTimes.times.length).toBe(d2Old.reviewTimes.times.length);
            });

            test('answers', () => {
                expect(d1.recordAnswers.size).toBe(d2Old.recordAnswers.size);
            });

            test('unverifiedEmails', () => {
                expect(d1.unverifiedEmails.length).toBe(d2Old.unverifiedEmails.length);
            });

            test('unverifiedPhones', () => {
                expect(d1.unverifiedPhones.length).toBe(d2Old.unverifiedPhones.length);
            });

            test('unverifiedAddresses', () => {
                expect(d1.unverifiedAddresses.length).toBe(d2Old.unverifiedAddresses.length);
            });

            test('notes', () => {
                expect(d1.notes).toEqual('note1');
            });
        });

        describe('empty other details', () => {
            // #region arrange
            const m1 = new Member();
            const m2 = new Member();

            const recordAnswer = RecordAnswer.create({
                settings: RecordSettings.create({
                    name: TranslatedString.create('answer1'),
                    required: true,
                    choices: [],
                }),
            });

            const d1Old = MemberDetails.create({
                firstName: 'John',
                lastName: 'Doe',
                birthDay: new Date(1990, 1, 1),
                memberNumber: '123',
                uitpasNumberDetails: UitpasNumberDetails.create({
                    uitpasNumber: '56',
                }),
                email: 'b7v2x@example.com',
                phone: '04863544',
                gender: Gender.Male,
                requiresFinancialSupport: BooleanStatus.create({ value: true }),
                dataPermissions: BooleanStatus.create({ value: true }),
                address: Address.create({
                    city: 'Amsterdam',
                    street: 'Mozartstraat',
                    number: '1',
                    postalCode: '1011AB',
                    country: Country.Netherlands,
                }),
                parents: [Parent.create({ firstName: 'John', lastName: 'Doe' })],
                emergencyContacts: [
                    EmergencyContact.create({
                        name: 'blabla',
                        title: 'title',
                        phone: '04863544654',
                    }),
                ],
                reviewTimes: ReviewTimes.create({
                    times: [
                        ReviewTime.create({
                            name: 'parents',
                            reviewedAt: new Date(2020, 1, 1),
                        }),
                        ReviewTime.create({
                            name: 'details',
                            reviewedAt: new Date(2021, 1, 1),
                        }),
                    ],
                }),
                recordAnswers: new Map([[recordAnswer.id, recordAnswer]]),
                unverifiedEmails: ['email1@test.be', 'email2@test.be'],
                unverifiedPhones: ['04863545', '04863546'],
                unverifiedAddresses: [
                    Address.create({
                        city: 'Amsterdam',
                        street: 'Mozartstraat',
                        number: '2',
                        postalCode: '1011AB',
                        country: Country.Netherlands,
                    }),
                ],
                notes: 'note1',
            });

            const d2Old = MemberDetails.create({
                firstName: ' ',
                lastName: '',
                birthDay: undefined,
                memberNumber: undefined,
                uitpasNumberDetails: undefined,
                email: ' ',
                phone: undefined,
                gender: Gender.Other,
                requiresFinancialSupport: undefined,
                dataPermissions: undefined,
                address: undefined,
                parents: [],
                emergencyContacts: [],
                reviewTimes: undefined,
                recordAnswers: undefined,
                unverifiedEmails: [],
                unverifiedPhones: [],
                unverifiedAddresses: [],
                notes: undefined,
            });

            m1.details = d1Old.clone();
            m2.details = d2Old.clone();
            // #endregion

            // act
            let d1: MemberDetails;

            beforeAll(() => {
                mergeMemberDetails(m1, m2);
                d1 = m1.details;
            });

            // assert
            test('firstName', () => {
                expect(d1.firstName).toBe(d1Old.firstName);
            });

            test('lastName', () => {
                expect(d1.lastName).toBe(d1Old.lastName);
            });

            test('memberNumber', () => {
                expect(d1.memberNumber).toBe(d1Old.memberNumber);
            });

            test('uitpasNumber', () => {
                expect(d1.uitpasNumberDetails?.uitpasNumber).toBe(
                    d1Old.uitpasNumberDetails?.uitpasNumber,
                );
            });

            test('email', () => {
                expect(d1.email).toBe(d1Old.email);
                expect(d1.unverifiedEmails).not.toContain(d2Old.email);
            });

            test('phone', () => {
                expect(d1.phone).toBe(d1Old.phone);
                expect(d1.unverifiedPhones).not.toContain(d2Old.phone);
            });

            test('gender', () => {
                expect(d1.gender).toBe(d1Old.gender);
            });

            test('birthDay', () => {
                expect(d1.birthDay?.getTime() ?? -1).toBe(d1Old.birthDay?.getTime() ?? -1);
            });

            test('requires financial support', () => {
                expect(d1.requiresFinancialSupport?.date.getTime() ?? -1).toBe(
                    d1Old.requiresFinancialSupport?.date.getTime() ?? -1,
                );
            });

            test('data permissions', () => {
                expect(d1.dataPermissions?.date.getTime() ?? -1).toBe(
                    d1Old.dataPermissions?.date.getTime() ?? -1,
                );
            });

            test('address', () => {
                expect(d1.address?.id).toBe(d1Old.address?.id);
            });

            test('parents', () => {
                expect(d1.parents.length).toBe(d1Old.parents.length);
            });

            test('emergency contacts', () => {
                expect(d1.emergencyContacts.length).toBe(d1Old.emergencyContacts.length);
            });

            test('review times', () => {
                expect(d1.reviewTimes.times.length).toBe(d1Old.reviewTimes.times.length);
            });

            test('answers', () => {
                expect(d1.recordAnswers.size).toBe(d1Old.recordAnswers.size);
            });

            test('unverifiedEmails', () => {
                expect(d1.unverifiedEmails.length).toBe(d1Old.unverifiedEmails.length);
            });

            test('unverifiedPhones', () => {
                expect(d1.unverifiedPhones.length).toBe(d1Old.unverifiedPhones.length);
            });

            test('unverifiedAddresses', () => {
                expect(d1.unverifiedAddresses.length).toBe(d1Old.unverifiedAddresses.length);
            });

            test('notes', () => {
                expect(d1.notes).toEqual('note1');
            });
        });

        describe('complete base and other details', () => {
            // #region arrange
            const m1 = new Member();
            const m2 = new Member();

            const recordAnswer1 = RecordAnswer.create({
                settings: RecordSettings.create({
                    name: TranslatedString.create('answer1'),
                    required: true,
                    choices: [],
                }),
            });

            const recordAnswer1b = recordAnswer1.clone();
            recordAnswer1b.date = new Date(1990, 1, 1);

            const recordAnswer2 = RecordAnswer.create({
                settings: RecordSettings.create({
                    name: TranslatedString.create('answer2'),
                    required: true,
                    choices: [],
                }),
            });

            // will not changed because cloned
            const oldParent1 = Parent.create({
                firstName: 'John',
                lastName: 'Doe',
                email: 'john@test.be',
                phone: '04111111',
            });

            const parent1Alt = Parent.create({
                firstName: 'John',
                lastName: 'Doe',
                email: 'oldJohn@test.be',
                phone: '0499999',
                address: Address.create({
                    street: 'John street',
                    number: '5',
                    city: 'Amsterdam',
                    postalCode: '1011AB',
                    country: Country.Belgium,
                }),
            });

            const d1Old = MemberDetails.create({
                firstName: 'Jöhn',
                lastName: 'Dôe',
                birthDay: new Date(1990, 1, 1),
                memberNumber: '123',
                uitpasNumberDetails: UitpasNumberDetails.create({
                    uitpasNumber: '56',
                    socialTariff: UitpasSocialTariff.create({
                        status: UitpasSocialTariffStatus.Unknown,
                        updatedAt: new Date(2000, 0, 1),
                    }),
                }),
                email: 'b7v2x@example.com',
                phone: '04863544',
                gender: Gender.Male,
                requiresFinancialSupport: BooleanStatus.create({
                    value: true,
                    date: new Date(2021, 1, 1),
                }),
                dataPermissions: BooleanStatus.create({
                    value: true,
                    date: new Date(2020, 1, 1),
                }),
                address: Address.create({
                    city: 'Amsterdam',
                    street: 'Mozartstraat',
                    number: '1',
                    postalCode: '1011AB',
                    country: Country.Netherlands,
                }),
                parents: [oldParent1],
                emergencyContacts: [
                    EmergencyContact.create({
                        name: 'blabla',
                        title: 'title',
                        phone: '04863544654',
                    }),
                    EmergencyContact.create({
                        name: 'blabla2',
                        title: 'title2',
                        phone: '04863544654',
                    }),
                ],
                reviewTimes: ReviewTimes.create({
                    times: [
                        ReviewTime.create({
                            name: 'parents',
                            reviewedAt: new Date(2020, 1, 1),
                        }),
                        ReviewTime.create({
                            name: 'details',
                            reviewedAt: new Date(2021, 1, 1),
                        }),
                    ],
                }),
                recordAnswers: new Map([[recordAnswer1.id, recordAnswer1]]),
                unverifiedEmails: ['email1@test.be', 'email2@test.be'],
                unverifiedPhones: ['04863545', '04863546'],
                unverifiedAddresses: [
                    Address.create({
                        city: 'Amsterdam',
                        street: 'Mozartstraat',
                        number: '2',
                        postalCode: '1011AB',
                        country: Country.Netherlands,
                    }),
                ],
                notes: 'note1',
            });

            const d2Old = MemberDetails.create({
                firstName: 'John',
                lastName: 'Doe',
                birthDay: new Date(2000, 1, 1),
                memberNumber: '123456',
                uitpasNumberDetails: UitpasNumberDetails.create({
                    uitpasNumber: '567',
                    socialTariff: UitpasSocialTariff.create({
                        status: UitpasSocialTariffStatus.Active,
                        updatedAt: new Date(2000, 0, 2),
                    }),
                }),
                email: 'other@example.com',
                phone: '048635449',
                gender: Gender.Female,
                // earlier date
                requiresFinancialSupport: BooleanStatus.create({
                    value: false,
                    date: new Date(2020, 1, 1),
                }),
                // older date
                dataPermissions: BooleanStatus.create({
                    value: false,
                    date: new Date(2021, 1, 1),
                }),
                address: Address.create({
                    city: 'Amsterdam',
                    street: 'Mozartstraat',
                    number: '5',
                    postalCode: '1011AB',
                    country: Country.Netherlands,
                }),
                parents: [parent1Alt, Parent.create({ firstName: 'John', lastName: 'Other' })],
                emergencyContacts: [
                    EmergencyContact.create({
                        name: 'other emergency contact',
                        title: 'title',
                        phone: '04863544654',
                    }),
                    EmergencyContact.create({
                        name: 'blabla',
                        title: 'title',
                        phone: '04863544654',
                    }),
                ],
                reviewTimes: ReviewTimes.create({
                    times: [
                        ReviewTime.create({
                            name: 'parents',
                            reviewedAt: new Date(2019, 1, 1),
                        }),
                        ReviewTime.create({
                            name: 'details',
                            reviewedAt: new Date(2023, 1, 1),
                        }),
                    ],
                }),
                recordAnswers: new Map([
                    [recordAnswer2.id, recordAnswer2],
                    [recordAnswer1.id, recordAnswer1],
                    [recordAnswer1b.id, recordAnswer1b],
                ]),
                unverifiedEmails: ['otherUnverivied@test.be'],
                unverifiedPhones: ['0486354599', '0486354699'],
                unverifiedAddresses: [
                    Address.create({
                        city: 'Amsterdam',
                        street: 'AndereStraat',
                        number: '100',
                        postalCode: '1011AB',
                        country: Country.Netherlands,
                    }),
                ],
                notes: 'note2',
            });

            m1.details = d1Old.clone();
            m2.details = d2Old.clone();
            // #endregion

            // act
            let d1: MemberDetails;
            let parent1: Parent;

            beforeAll(() => {
                mergeMemberDetails(m1, m2);
                d1 = m1.details;
                parent1 = d1.parents.find((p) => p.id === oldParent1.id)!;
            });

            // assert
            test('firstName', () => {
                expect(d1.firstName).toBe(d1Old.firstName);
            });

            test('lastName', () => {
                expect(d1.lastName).toBe(d1Old.lastName);
            });

            test('memberNumber', () => {
                expect(d1.memberNumber).toBe(d1Old.memberNumber);
            });

            test('uitpasNumber', () => {
                expect(d1.uitpasNumberDetails?.uitpasNumber).toBe(
                    d2Old.uitpasNumberDetails?.uitpasNumber,
                );
            });

            test('email', () => {
                expect(d1.email).toBe(d2Old.email);
                expect(d1.alternativeEmails).toContain(d1Old.email);
                expect(d1.unverifiedEmails).not.toContain(d1Old.email);
            });

            test('phone', () => {
                expect(d1.phone).toBe(d2Old.phone);
                expect(d1.unverifiedPhones).toContain(d1Old.phone);
            });

            test('gender', () => {
                expect(d1.gender).toBe(d2Old.gender);
            });

            test('birthDay', () => {
                expect(d1.birthDay?.getTime() ?? -1).toBe(d2Old.birthDay?.getTime() ?? -1);
            });

            test('requires financial support', () => {
                expect(d1.requiresFinancialSupport?.date.getTime() ?? -1).toBe(
                    d1Old.requiresFinancialSupport?.date.getTime() ?? -1,
                );
            });

            test('data permissions', () => {
                expect(d1.dataPermissions?.date.getTime() ?? -1).toBe(
                    d2Old.dataPermissions?.date.getTime() ?? -1,
                );
            });

            test('address', () => {
                expect(d1.address?.id).toBe(d2Old.address?.id);
                expect(d1.unverifiedAddresses.map((a) => a.id)).toContain(d1Old.address?.id);
            });

            test('parents', () => {
                expect(d1.parents.length).toBe(2);
                expect(parent1.firstName).toBe(parent1Alt.firstName);
                expect(parent1.lastName).toBe(parent1Alt.lastName);
                expect(parent1.email).toBe(parent1Alt.email?.toLowerCase());
                expect(parent1.phone).toBe(parent1Alt.phone);
                expect(parent1.address?.id).toBe(parent1Alt.address?.id);
                expect(d1.unverifiedPhones).toContain(oldParent1.phone);
                expect(parent1.alternativeEmails).toContain(oldParent1.email!.toLocaleLowerCase());
            });

            test('emergency contacts', () => {
                expect(d1.emergencyContacts.length).toBe(3);
            });

            test('review times', () => {
                expect(d1.reviewTimes.times.length).toBe(2);
            });

            test('answers', () => {
                expect(d1.recordAnswers.size).toBe(3);
            });

            test('unverifiedEmails', () => {
                expect(d1.unverifiedEmails.sort()).toEqual(
                    ['email1@test.be', 'email2@test.be', 'otherunverivied@test.be'].sort(),
                );
            });

            test('unverifiedPhones', () => {
                expect(d1.unverifiedPhones.length).toBe(6);
            });

            test('unverifiedAddresses', () => {
                // expect(d1.unverifiedAddresses.length).toBe(3);

                // Should be combination of unverified addresses + address of the second member (which coulnd't be merged)
                const addressIds = d1.unverifiedAddresses.map((a) => a.id);
                expect(addressIds.sort()).toEqual(
                    [
                        d1Old.address!.id,
                        d1Old.unverifiedAddresses[0].id,
                        d2Old.unverifiedAddresses[0].id,
                    ].sort(),
                );
            });

            test('notes', () => {
                expect(d1.notes).toEqual('note1\nnote2');
            });
        });
    });

    test('select base member should return last created member', () => {
        const m1 = new Member();
        m1.createdAt = new Date(2020, 0, 1);
        m1.id = uuidv4();
        const m2 = new Member();
        m2.createdAt = new Date(2021, 0, 1);
        m2.id = uuidv4();
        const m3 = new Member();
        m3.createdAt = new Date(2022, 0, 1);
        m3.id = uuidv4();

        const members = [m1, m3, m2];

        const { base, others } = selectBaseMember(members);

        expect(base.id).toBe(m3.id);

        expect(others).toHaveLength(2);
        const otherIds = others.map((m) => m.id);
        expect(otherIds).toContain(m1.id);
        expect(otherIds).toContain(m2.id);
    });

    describe('Regressions', () => {
        /**
         * tests STA-460
         */
        test('Members with same email addreses do not get the email added as alternative email', () => {
            const m1 = new Member();
            const m2 = new Member();

            const base = MemberDetails.create({
                email: 'example@example.com',
                firstName: 'John',
                lastName: 'Doe',
            });

            const other = MemberDetails.create({
                email: 'example@example.com',
                firstName: 'John',
                lastName: 'Doe',
            });

            m1.details = base.clone();
            m2.details = other.clone();

            mergeMemberDetails(m1, m2);

            expect(m1.details.email).toBe('example@example.com');
            expect(m1.details.alternativeEmails).toEqual([]);
        });

        describe('Parent national register number and tax dependency get merged', () => {
            function mergeParents(baseParent: Parent, otherParent: Parent) {
                const m1 = new Member();
                const m2 = new Member();
                m1.details = MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [baseParent],
                });
                m2.details = MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [otherParent],
                });

                mergeMemberDetails(m1, m2);

                expect(m1.details.parents).toHaveLength(1);
                return m1.details.parents[0];
            }

            test('Values of other are copied to base', () => {
                const parent = mergeParents(
                    Parent.create({ firstName: 'Jane', lastName: 'Doe' }),
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: '93.10.07-123.45',
                        isMemberTaxDependent: true,
                    }),
                );

                expect(parent.nationalRegisterNumber).toBe('93.10.07-123.45');
                expect(parent.isMemberTaxDependent).toBe(true);
            });

            test('Values of base are kept when other is empty', () => {
                const parent = mergeParents(
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: '93.10.07-123.45',
                        isMemberTaxDependent: false,
                    }),
                    Parent.create({ firstName: 'Jane', lastName: 'Doe' }),
                );

                expect(parent.nationalRegisterNumber).toBe('93.10.07-123.45');
                expect(parent.isMemberTaxDependent).toBe(false);
            });

            test('Values of other have priority', () => {
                const parent = mergeParents(
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: '93.10.07-123.45',
                        isMemberTaxDependent: true,
                    }),
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: '94.10.07-123.45',
                        isMemberTaxDependent: false,
                    }),
                );

                expect(parent.nationalRegisterNumber).toBe('94.10.07-123.45');
                expect(parent.isMemberTaxDependent).toBe(false);
            });

            test('[Regression] An opt-out does not replace a known national register number', () => {
                const parent = mergeParents(
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: '93.10.07-123.45',
                    }),
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: NationalRegisterNumberOptOut,
                    }),
                );

                expect(parent.nationalRegisterNumber).toBe('93.10.07-123.45');
            });

            test('An opt-out is copied when there is no national register number yet', () => {
                const parent = mergeParents(
                    Parent.create({ firstName: 'Jane', lastName: 'Doe' }),
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        nationalRegisterNumber: NationalRegisterNumberOptOut,
                    }),
                );

                expect(parent.nationalRegisterNumber).toBe(NationalRegisterNumberOptOut);
            });
        });

        type RegisterNumber = MemberDetails['nationalRegisterNumber'];
        const registerNumbers: Record<'base' | 'other' | 'expected', RegisterNumber>[] = [
            { base: null, other: '93.10.07-123.45', expected: '93.10.07-123.45' },
            {
                base: NationalRegisterNumberOptOut,
                other: '93.10.07-123.45',
                expected: '93.10.07-123.45',
            },
            {
                base: '93.10.07-123.45',
                other: NationalRegisterNumberOptOut,
                expected: '93.10.07-123.45',
            },
            { base: '93.10.07-123.45', other: '94.10.07-123.45', expected: '93.10.07-123.45' },
            {
                base: null,
                other: NationalRegisterNumberOptOut,
                expected: NationalRegisterNumberOptOut,
            },
            {
                base: NationalRegisterNumberOptOut,
                other: null,
                expected: NationalRegisterNumberOptOut,
            },
        ];
        test.each(registerNumbers)(
            '[Regression] a known national register number of a member is kept',
            ({ base, other, expected }) => {
                const m1 = new Member();
                const m2 = new Member();
                m1.details = MemberDetails.create({
                    firstName: 'John',
                    nationalRegisterNumber: base,
                });
                m2.details = MemberDetails.create({
                    firstName: 'John',
                    nationalRegisterNumber: other,
                });

                mergeMemberDetails(m1, m2);

                expect(m1.details.nationalRegisterNumber).toBe(expected);
            },
        );

        describe('Parents have access get merged', () => {
            test('False other', () => {
                const m1 = new Member();
                const m2 = new Member();

                const base = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                });

                const other = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: false }),
                });

                m1.details = base.clone();
                m2.details = other.clone();

                mergeMemberDetails(m1, m2);

                expect(m1.details.email).toBe('example@example.com');
                expect(m1.details.parentsHaveAccess?.value).toEqual(false);
            });
            test('True other', () => {
                const m1 = new Member();
                const m2 = new Member();

                const base = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                });

                const other = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: true }),
                });

                m1.details = base.clone();
                m2.details = other.clone();

                mergeMemberDetails(m1, m2);

                expect(m1.details.email).toBe('example@example.com');
                expect(m1.details.parentsHaveAccess?.value).toEqual(true);
            });

            test('Both different other prefer newest other', () => {
                const m1 = new Member();
                const m2 = new Member();

                const base = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: true, date: new Date(0) }),
                });

                const other = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: false, date: new Date(1) }),
                });

                m1.details = base.clone();
                m2.details = other.clone();

                mergeMemberDetails(m1, m2);

                expect(m1.details.email).toBe('example@example.com');
                expect(m1.details.parentsHaveAccess?.value).toEqual(false);
            });

            test('Both different other prefer newest base', () => {
                const m1 = new Member();
                const m2 = new Member();

                const base = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: true, date: new Date(1) }),
                });

                const other = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: false, date: new Date(0) }),
                });

                m1.details = base.clone();
                m2.details = other.clone();

                mergeMemberDetails(m1, m2);

                expect(m1.details.email).toBe('example@example.com');
                expect(m1.details.parentsHaveAccess?.value).toEqual(true);
            });

            test('Both different other prefer newest base 2', () => {
                const m1 = new Member();
                const m2 = new Member();

                const base = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: false, date: new Date(1) }),
                });

                const other = MemberDetails.create({
                    email: 'example@example.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    parentsHaveAccess: BooleanStatus.create({ value: true, date: new Date(0) }),
                });

                m1.details = base.clone();
                m2.details = other.clone();

                mergeMemberDetails(m1, m2);

                expect(m1.details.email).toBe('example@example.com');
                expect(m1.details.parentsHaveAccess?.value).toEqual(false);
            });
        });
    });
});

describe('mergeTwoMembers balance items', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const createBalanceItem = async (organizationId: string, member: Member, unitPrice: number) => {
        return await new BalanceItemFactory({
            organizationId,
            memberId: member.id,
            amount: 1,
            unitPrice,
            relations: new Map([
                [
                    BalanceItemRelationType.Member,
                    BalanceItemRelation.create({
                        id: member.id,
                        name: new TranslatedString(member.details.name),
                    }),
                ],
            ]),
        }).create();
    };

    test('moves the balance items to the base member, rewrites the Member relation and recalculates cached balances', async () => {
        const organization = await new OrganizationFactory({}).create();
        const base = await new MemberFactory({
            organization,
            firstName: 'Base',
            lastName: 'Member',
        }).create();
        const other = await new MemberFactory({
            organization,
            firstName: 'Other',
            lastName: 'Member',
        }).create();

        const baseItem = await createBalanceItem(organization.id, base, 30_00);
        const otherItem = await createBalanceItem(organization.id, other, 50_00);

        // Warm up the cached balances so both members have a stale value before merging
        await CachedBalance.updateForMembers(organization.id, [base.id, other.id]);

        await mergeTwoMembers(base, other);

        // The balance item of the removed member now belongs to the base member
        const movedItem = await BalanceItem.getByID(otherItem.id);
        expect(movedItem?.memberId).toBe(base.id);

        // Its Member relation is rewritten to point to the base member
        const relation = movedItem?.relations.get(BalanceItemRelationType.Member);
        expect(relation?.id).toBe(base.id);
        expect(relation?.name.toString()).toBe(base.details.name);

        // The balance item that was already on the base member is untouched
        const keptItem = await BalanceItem.getByID(baseItem.id);
        expect(keptItem?.memberId).toBe(base.id);
        expect(keptItem?.relations.get(BalanceItemRelationType.Member)?.id).toBe(base.id);

        // Make sure all scheduled cached balance updates have run
        await BalanceItemService.flushAll();

        // The base member now owes both balance items
        const [baseBalance] = await CachedBalance.getForObjects(
            [base.id],
            organization.id,
            ReceivableBalanceType.member,
        );
        expect(baseBalance?.amountOpen).toBe(80_00);

        // The removed member no longer has an outstanding cached balance
        const [otherBalance] = await CachedBalance.getForObjects(
            [other.id],
            organization.id,
            ReceivableBalanceType.member,
        );
        expect(otherBalance?.amountOpen ?? 0).toBe(0);
    });
});

describe('mergeTwoMembers lastRegisteredAt', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const createMembers = async (
        baseLastRegisteredAt: Date | null,
        otherLastRegisteredAt: Date | null,
    ) => {
        const organization = await new OrganizationFactory({}).create();
        const base = await new MemberFactory({ organization }).create();
        const other = await new MemberFactory({ organization }).create();

        base.lastRegisteredAt = baseLastRegisteredAt;
        await base.save();
        other.lastRegisteredAt = otherLastRegisteredAt;
        await other.save();

        return { base, other };
    };

    test('takes the most recent lastRegisteredAt of both members', async () => {
        const { base, other } = await createMembers(new Date(2024, 0, 1), new Date(2025, 0, 1));
        await mergeTwoMembers(base, other, { updateDocuments: false });

        const reloaded = await Member.getByID(base.id);
        expect(reloaded?.lastRegisteredAt).toEqual(new Date(2025, 0, 1));
    });

    test('takes lastRegisteredAt of the other member when the base member has none', async () => {
        const { base, other } = await createMembers(null, new Date(2025, 0, 1));
        await mergeTwoMembers(base, other, { updateDocuments: false });

        const reloaded = await Member.getByID(base.id);
        expect(reloaded?.lastRegisteredAt).toEqual(new Date(2025, 0, 1));
    });

    test('keeps a more recent lastRegisteredAt of the base member', async () => {
        const { base, other } = await createMembers(new Date(2025, 0, 1), new Date(2024, 0, 1));
        await mergeTwoMembers(base, other, { updateDocuments: false });

        const reloaded = await Member.getByID(base.id);
        expect(reloaded?.lastRegisteredAt).toEqual(new Date(2025, 0, 1));
    });
});

describe('mergeTwoMembers profile picture', () => {
    const createImage = (path: string) =>
        Image.create({
            source: new File({ id: path, server: 'https://files.example.com', path, size: 1 }),
        });

    test.each([
        ['base.png', 'other.png', 'base.png'],
        [null, 'other.png', 'other.png'],
        ['base.png', null, 'base.png'],
    ])('%s and %s become %s, and the archived copy has none', async (basePath, otherPath, path) => {
        const organization = await new OrganizationFactory({}).create();
        const base = await new MemberFactory({ organization }).create();
        const other = await new MemberFactory({ organization }).create();
        for (const [member, path, value] of [
            [base, basePath, false],
            [other, otherPath, true],
        ] as const) {
            member.details.profilePicture = path ? createImage(path) : null;
            member.details.profilePictureConsent = path
                ? ProfilePictureConsent.create({
                      pictureId: member.details.profilePicture!.id,
                      value,
                  })
                : null;
            await member.save();
        }

        await mergeTwoMembers(base, other);

        const { details } = (await Member.getByID(base.id))!;
        expect(details.profilePicture?.source.path).toBe(path);
        // Belongs to the picture that is kept
        expect(details.pictureConsent).toBe(path === 'other.png');
        const archived = await MergedMember.select().where('mergedToId', base.id).first(true);
        expect(archived.details.profilePicture).toBeNull();
    });

    test.each([['other.png'], [null]])(
        'a member that only shows the name keeps that choice with %s',
        async (path) => {
            const organization = await new OrganizationFactory({}).create();
            const base = await new MemberFactory({ organization }).create();
            const other = await new MemberFactory({ organization }).create();
            base.details.profilePictureConsent = ProfilePictureConsent.create({
                pictureId: 'removed',
                value: false,
            });
            await base.save();
            if (path) {
                const picture = createImage(path);
                other.details.profilePicture = picture;
                other.details.profilePictureConsent = ProfilePictureConsent.create({
                    pictureId: picture.id,
                    value: true,
                });
                await other.save();
            }

            await mergeTwoMembers(base, other);

            const { details } = (await Member.getByID(base.id))!;
            expect(details.profilePicture?.source.path ?? null).toBe(path);
            expect(details.pictureConsent).toBeNull();
            expect(details.profilePictureConsent?.value).toBe(false);
        },
    );
});
