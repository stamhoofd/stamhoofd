import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, Group, GroupSettings, GroupType, Organization, Permissions, Platform, RecordCategory, RecordSettings, RecordType, ResourcePermissions, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { RelationFilterBuilder } from '../RelationUIFilter';
import type { UIFilterBuilder } from '../UIFilter';
import { useAdvancedRegistrationWithMemberUIFilterBuilders } from './registrations-with-member';

const organization = Organization.create({ name: 'Scouts Gent' });

function getMemberFilterBuilders({ periodId }: { periodId?: string | null } = {}) {
    TestUtils.setEnvironment('userMode', 'organization');
    const context = new SessionContext(organization, Platform.create({}));
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }),
    });

    let builders: UIFilterBuilder[] = [];
    render(defineComponent({
        setup() {
            builders = useAdvancedRegistrationWithMemberUIFilterBuilders({ multipleGroups: true, periodId }).filterBuilders.value;
            return () => null;
        },
    }), {
        global: {
            provide: {
                $context: context,
                stamhoofd_app: 'dashboard',
            },
        },
    });

    return findGroupBuilder(builders, '%16d').builders;
}

function findGroupBuilder(builders: UIFilterBuilder[], name: string) {
    const builder = builders.find(b => b.name === $t(name) && b instanceof GroupUIFilterBuilder);
    if (!(builder instanceof GroupUIFilterBuilder)) {
        throw new Error(`Builder ${name} not found`);
    }
    return builder;
}

function findRelationBuilder(builders: UIFilterBuilder[], name: string) {
    const builder = builders.find(b => b.name === $t(name) && b instanceof RelationFilterBuilder);
    if (!(builder instanceof RelationFilterBuilder)) {
        throw new Error(`Builder ${name} not found`);
    }
    return builder;
}

function getCount(builder: RelationFilterBuilder<string | number | boolean | Date | null>, type: GroupType) {
    const group = Group.create({
        type,
        settings: GroupSettings.create({ name: new TranslatedString('Kapoenen'), registeredMembers: 12 }),
    });
    const object = type === GroupType.EventRegistration ? Event.create({ name: TranslatedString.create('Kamp'), group }) : group;
    return builder.relationFetcher.resultsToOptions([object])[0].count;
}

describe('member filters in the registrations table', () => {
    test('show no number of members per group, because the table returns registrations', () => {
        const builders = getMemberFilterBuilders();
        expect(getCount(findRelationBuilder(builders, '%wH'), GroupType.Membership)).toBeUndefined();
        expect(getCount(findRelationBuilder(builders, '%1IQ'), GroupType.WaitingList)).toBeUndefined();
        expect(getCount(findRelationBuilder(builders, '%1IR'), GroupType.EventRegistration)).toBeUndefined();

        for (const name of ['%c0', '%BU']) {
            const registration = findGroupBuilder(builders, name);
            expect(getCount(findRelationBuilder(registration.builders, '%14Z'), GroupType.Membership)).toBeUndefined();
        }
    });

    test('list the groups and activities of the period of the table', () => {
        const builders = getMemberFilterBuilders({ periodId: 'past-period' });
        expect(findRelationBuilder(builders, '%wH').relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(findRelationBuilder(builders, '%1IQ').relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(findRelationBuilder(builders, '%1IR').relationFetcher.filter).toEqual({ group: { $elemMatch: { periodId: 'past-period' } } });

        const currentRegistration = findGroupBuilder(builders, '%c0');
        expect(findRelationBuilder(currentRegistration.builders, '%14Z').relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(currentRegistration.wrapper).toHaveProperty('registrations.$elemMatch.$and.1', { periodId: 'past-period' });
    });
});

describe('questionnaires in the registrations table of a group', () => {
    const allergies = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Checkbox });
    const photos = RecordSettings.create({ name: TranslatedString.create('Foto’s'), type: RecordType.Checkbox });
    const group = Group.create({
        organizationId: organization.id,
        periodId: organization.period.period.id,
        settings: GroupSettings.create({
            name: new TranslatedString('Kapoenen'),
            recordCategories: [
                RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [allergies] }),
                RecordCategory.create({ name: TranslatedString.create('Privacy'), records: [photos] }),
            ],
        }),
    });

    function getRoot(groupLevel: PermissionLevel) {
        TestUtils.setEnvironment('userMode', 'organization');
        const context = new SessionContext(organization, Platform.create({}));
        context.user = UserWithMembers.create({
            email: 'admin@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([[organization.id, Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([[PermissionsResourceType.Groups, new Map([[group.id, ResourcePermissions.create({ level: groupLevel })]])]]),
                })]]),
            }),
        });

        let builders: UIFilterBuilder[] = [];
        render(defineComponent({
            setup() {
                builders = useAdvancedRegistrationWithMemberUIFilterBuilders({ multipleGroups: false, currentGroup: group }).filterBuilders.value;
                return () => null;
            },
        }), {
            global: {
                provide: {
                    $context: context,
                    stamhoofd_app: 'dashboard',
                },
            },
        });
        return builders[0] as GroupUIFilterBuilder;
    }

    test('lists each questionnaire of the group as a group of its questions before Geavanceerd, only for an admin who can read the group', () => {
        const groups = getRoot(PermissionLevel.Read).creatableBuilderGroups;

        expect(groups.slice(1).map(g => ({ title: g.title, names: g.builders.map(b => b.name) }))).toEqual([
            { title: 'Medische fiche', names: ['Medische fiche → Allergieën'] },
            { title: 'Privacy', names: ['Privacy → Foto’s'] },
            { title: $t('%HQ'), names: [$t('%16d')] },
        ]);
        const read = getRoot(PermissionLevel.Read).fromFilter({ recordAnswers: { [allergies.id]: { selected: { $in: [true] } } } }) as GroupUIFilter;
        expect(read.filters.map(f => f.builder.name)).toEqual(['Medische fiche → Allergieën']);

        expect(getRoot(PermissionLevel.None).creatableBuilderGroups.map(g => g.title)).not.toContain('Medische fiche');
    });
});
