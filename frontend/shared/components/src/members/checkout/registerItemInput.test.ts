import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { MemberDetails as MemberDetailsType } from '@stamhoofd/structures';
import { EmergencyContact, Group, GroupPrice, GroupSettings, GroupType, MemberDetails, MembersBlob, MemberWithRegistrationsBlob, Organization, OrganizationMetaData, OrganizationRecordsConfiguration, OrganizationRegistrationPeriod, Permissions, Platform, PlatformFamily, PropertyFilter, RecordCategory, RecordSettings, RecordType, RegisterItem, Registration, RegistrationPeriod, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { describe, expect, test } from 'vitest';
import { getRegisterItemMissingData, registerItemNeedsInput } from './registerItemInput';

const noUser = { user: null } as unknown as SessionContext;

function yearsAgo(years: number) {
    const date = new Date();
    date.setFullYear(date.getFullYear() - years);
    return date;
}

/**
 * Like in platform mode: a member without an organization of its own, with a registration in a group of a local organization.
 * The local organization asks UiTPAS and financial support (optional). An activity of another organization is in the cart.
 */
function createItem(options: {
    details?: Partial<MemberDetailsType>;
    localConfiguration?: Partial<OrganizationRecordsConfiguration>;
    activityConfiguration?: Partial<OrganizationRecordsConfiguration>;
    activityOrganizationConfiguration?: Partial<OrganizationRecordsConfiguration>;
    sameOrganization?: boolean;
} = {}) {
    const period = RegistrationPeriod.create({});
    const localOrganization = Organization.create({
        period: OrganizationRegistrationPeriod.create({ period }),
        meta: OrganizationMetaData.create({
            recordsConfiguration: OrganizationRecordsConfiguration.create({
                financialSupport: true,
                uitpasNumber: new PropertyFilter(null, null),
                ...options.localConfiguration,
            }),
        }),
    });
    const localGroup = Group.create({
        organizationId: localOrganization.id,
        periodId: period.id,
        settings: GroupSettings.create({ name: TranslatedString.create('Welpen') }),
    });
    const activityOrganization = Organization.create({
        period: OrganizationRegistrationPeriod.create({ period }),
        meta: OrganizationMetaData.create({
            recordsConfiguration: OrganizationRecordsConfiguration.create(options.activityOrganizationConfiguration ?? {}),
        }),
    });
    const activity = Group.create({
        organizationId: activityOrganization.id,
        periodId: period.id,
        type: GroupType.EventRegistration,
        settings: GroupSettings.create({
            name: TranslatedString.create('Activiteit'),
            allowRegistrationsByOrganization: true,
            recordsConfiguration: OrganizationRecordsConfiguration.create(options.activityConfiguration ?? {}),
        }),
    });
    const blob = MembersBlob.create({
        members: [
            MemberWithRegistrationsBlob.create({
                organizationId: null,
                details: MemberDetails.create({ firstName: 'John', lastName: 'Doe', birthDay: yearsAgo(10), ...options.details }),
                registrations: [
                    Registration.create({
                        group: localGroup,
                        groupPrice: GroupPrice.create({}),
                        organizationId: localOrganization.id,
                        registeredAt: new Date(),
                        startDate: new Date(),
                    }),
                ],
            }),
        ],
        organizations: [localOrganization],
    });
    const family = PlatformFamily.create(blob, { platform: Platform.create({}) });
    const member = family.members[0];
    family.checkout.asOrganizationId = options.sameOrganization ? activityOrganization.id : localOrganization.id;
    const item = RegisterItem.defaultFor(member, activity, activityOrganization);
    family.checkout.add(item);
    return item;
}

function createQuestionnaire(records: RecordSettings[]) {
    return RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records });
}

function createQuestion(options: { required: boolean; externalPermissionLevel?: PermissionLevel }) {
    return RecordSettings.create({
        name: TranslatedString.create('Allergieën'),
        type: RecordType.Text,
        required: options.required,
        externalPermissionLevel: options.externalPermissionLevel ?? PermissionLevel.Write,
    });
}

/**
 * A questionnaire of the organization of the activity, enabled and required by the activity, as the settings of a group do it.
 */
function inheritedQuestionnaire(category: RecordCategory) {
    return {
        activityOrganizationConfiguration: { recordCategories: [category] },
        activityConfiguration: { inheritedRecordCategories: new Map([[category.id, new PropertyFilter(null, {})]]) },
    };
}

function localAdmin(item: RegisterItem) {
    const localOrganizationId = item.member.patchedMember.registrations[0].organizationId;
    const user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({
            organizationPermissions: new Map([[localOrganizationId, Permissions.create({ level: PermissionLevel.Full })]]),
        }),
    });
    return { user } as unknown as SessionContext;
}

describe('getRegisterItemMissingData', () => {
    test('reports the data that the activity requires', () => {
        const item = createItem({ activityConfiguration: { emergencyContacts: new PropertyFilter(null, {}) } });
        expect(item.validationError).toBeNull();
        expect(registerItemNeedsInput(item, noUser)).toBe(true);
        expect(getRegisterItemMissingData(item, noUser)).toHaveLength(1);
    });

    test('reports nothing once the required data is filled in', () => {
        const item = createItem({
            activityConfiguration: { emergencyContacts: new PropertyFilter(null, {}) },
            details: { emergencyContacts: [EmergencyContact.create({ name: 'Jane Doe', phone: '+32 470 00 00 00' })] },
        });
        expect(getRegisterItemMissingData(item, noUser)).toEqual([]);
    });

    test('never reports optional steps, also when they are still open', () => {
        const item = createItem();
        expect(item.validationError).toBeNull();
        // UiTPAS and financial support are still asked in the flow...
        expect(registerItemNeedsInput(item, noUser)).toBe(true);
        // ...but do not block the cart
        expect(getRegisterItemMissingData(item, noUser)).toEqual([]);
    });

    test('reports a required questionnaire of the organization of the activity', () => {
        const item = createItem(inheritedQuestionnaire(createQuestionnaire([createQuestion({ required: true })])));
        expect(registerItemNeedsInput(item, noUser)).toBe(true);
        expect(getRegisterItemMissingData(item, noUser)).toEqual(['Medische fiche']);
    });

    test('reports a required questionnaire to an admin of the local group, who has no permissions for the organization of the activity', () => {
        const item = createItem(inheritedQuestionnaire(createQuestionnaire([createQuestion({ required: true })])));
        expect(getRegisterItemMissingData(item, localAdmin(item))).toEqual(['Medische fiche']);
    });

    test('does not report a questionnaire without required questions', () => {
        const item = createItem(inheritedQuestionnaire(createQuestionnaire([createQuestion({ required: false })])));
        expect(getRegisterItemMissingData(item, noUser)).toEqual([]);
    });

    test('does not report required questions that the member steps do not ask', () => {
        // Only the first question can be answered in the member steps
        const item = createItem(inheritedQuestionnaire(createQuestionnaire([
            createQuestion({ required: false }),
            createQuestion({ required: true, externalPermissionLevel: PermissionLevel.Read }),
        ])));
        expect(getRegisterItemMissingData(item, noUser)).toEqual([]);
    });

    test('does not report the national register number when the tax certificate step asks it', () => {
        // Tax certificates are enabled by the local group, the activity requires the national register number
        const item = createItem({
            localConfiguration: { taxCertificates: true },
            activityConfiguration: { nationalRegisterNumber: new PropertyFilter(null, {}) },
        });
        expect(item.member.isPropertyEnabled('taxCertificates')).toBe(true);
        expect(getRegisterItemMissingData(item, noUser)).toEqual([]);
    });

    test('does not report the national register number when the admin may enable tax certificates for a severe disability', () => {
        // At 15, a member only needs a tax certificate with a severe disability, which only admins with full access can enable
        const item = createItem({
            details: { birthDay: yearsAgo(15) },
            localConfiguration: { taxCertificates: true },
            activityConfiguration: { nationalRegisterNumber: new PropertyFilter(null, {}) },
        });
        const localOrganizationId = item.member.patchedMember.registrations[0].organizationId;
        const user = UserWithMembers.create({
            email: 'admin@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([
                    [localOrganizationId, Permissions.create({ level: PermissionLevel.Full })],
                    [item.organization.id, Permissions.create({ level: PermissionLevel.Full })],
                ]),
            }),
        });
        expect(item.member.isPropertyEnabled('taxCertificates')).toBe(false);
        expect(getRegisterItemMissingData(item, { user } as unknown as SessionContext)).toEqual([]);
    });

    test('reports nothing for admins of the organization of the activity', () => {
        const item = createItem({ activityConfiguration: { emergencyContacts: new PropertyFilter(null, {}) }, sameOrganization: true });
        expect(item.checkout.isAdminFromSameOrganization).toBe(true);
        expect(getRegisterItemMissingData(item, noUser)).toEqual([]);
    });
});
