import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { MemberDetails as MemberDetailsType } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { EmergencyContact, Group, GroupSettings, GroupType, MemberDetails, MembersBlob, MemberWithRegistrationsBlob, Organization, OrganizationMetaData, OrganizationRecordsConfiguration, OrganizationRegistrationPeriod, Platform, PlatformFamily, Permissions, PropertyFilter, RecordCategory, RecordSettings, RecordType, RegisterItem, RegistrationPeriod, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { getRegisterItemMissingData, registerItemNeedsInput } from './registerItemInput';

const context = { user: null } as unknown as SessionContext;

/**
 * A member of a local group with optional UiTPAS and financial support, and an activity of another organization in the cart.
 */
function createItem(options: { details?: Partial<MemberDetailsType>; activityConfiguration?: Partial<OrganizationRecordsConfiguration>; sameOrganization?: boolean } = {}) {
    const period = RegistrationPeriod.create({});
    const localOrganization = Organization.create({
        period: OrganizationRegistrationPeriod.create({ period }),
        meta: OrganizationMetaData.create({
            recordsConfiguration: OrganizationRecordsConfiguration.create({
                financialSupport: true,
                uitpasNumber: new PropertyFilter(null, null),
            }),
        }),
    });
    const activityOrganization = Organization.create({
        period: OrganizationRegistrationPeriod.create({ period }),
    });
    const activity = Group.create({
        organizationId: activityOrganization.id,
        periodId: period.id,
        type: GroupType.EventRegistration,
        settings: GroupSettings.create({
            name: TranslatedString.create('Activiteit'),
            recordsConfiguration: OrganizationRecordsConfiguration.create(options.activityConfiguration ?? {}),
        }),
    });
    const blob = MembersBlob.create({
        members: [
            MemberWithRegistrationsBlob.create({
                organizationId: localOrganization.id,
                details: MemberDetails.create({ firstName: 'John', lastName: 'Doe', ...options.details }),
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

function createQuestionnaire(required: boolean) {
    return RecordCategory.create({
        name: TranslatedString.create('Medische fiche'),
        records: [
            RecordSettings.create({
                name: TranslatedString.create('Allergieën'),
                type: RecordType.Text,
                required,
            }),
        ],
    });
}

describe('getRegisterItemMissingData', () => {
    test('reports the data that the activity requires', () => {
        const item = createItem({ activityConfiguration: { emergencyContacts: new PropertyFilter(null, {}) } });
        expect(getRegisterItemMissingData(item, context)).toHaveLength(1);
    });

    test('reports nothing once the required data is filled in', () => {
        const item = createItem({
            activityConfiguration: { emergencyContacts: new PropertyFilter(null, {}) },
            details: { emergencyContacts: [EmergencyContact.create({ name: 'Jane Doe', phone: '+32 470 00 00 00' })] },
        });
        expect(getRegisterItemMissingData(item, context)).toEqual([]);
    });

    test('never reports optional steps, also when they are still open', () => {
        const item = createItem();
        // UiTPAS and financial support are still asked in the flow...
        expect(registerItemNeedsInput(item, context)).toBe(true);
        // ...but do not block the cart
        expect(getRegisterItemMissingData(item, context)).toEqual([]);
    });

    test('reports a required questionnaire that the activity enables', () => {
        const item = createItem({ activityConfiguration: { recordCategories: [createQuestionnaire(true)] } });
        expect(getRegisterItemMissingData(item, context)).toEqual(['Medische fiche']);
    });

    test('reports a required questionnaire to an admin of the local group, who has no permissions for the organization of the activity', () => {
        const item = createItem({ activityConfiguration: { recordCategories: [createQuestionnaire(true)] } });
        const localOrganizationId = item.member.patchedMember.organizationId!;
        const localAdmin = UserWithMembers.create({
            email: 'admin@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([[localOrganizationId, Permissions.create({ level: PermissionLevel.Full })]]),
            }),
        });
        expect(getRegisterItemMissingData(item, { user: localAdmin } as unknown as SessionContext)).toEqual(['Medische fiche']);
    });

    test('does not report a questionnaire without required questions', () => {
        const item = createItem({ activityConfiguration: { recordCategories: [createQuestionnaire(false)] } });
        expect(getRegisterItemMissingData(item, context)).toEqual([]);
    });

    test('reports nothing for admins of the organization of the activity', () => {
        const item = createItem({ activityConfiguration: { emergencyContacts: new PropertyFilter(null, {}) }, sameOrganization: true });
        expect(item.checkout.isAdminFromSameOrganization).toBe(true);
        expect(getRegisterItemMissingData(item, context)).toEqual([]);
    });
});
