import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, Group, GroupSettings, GroupType, Organization, Permissions, Platform, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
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
    const object = type === GroupType.EventRegistration ? Event.create({ name: 'Kamp', group }) : group;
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
