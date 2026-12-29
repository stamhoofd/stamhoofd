import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { OrganizationTag, Permissions, Platform, PlatformConfig, ResourcePermissions, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import type { GroupUIFilterBuilder } from '../GroupUIFilter';
import type { UIFilterBuilder } from '../UIFilter';
import { useGetOrganizationUIFilterBuilders } from './organizations';
import { useGetWebshopUIFilterBuilders } from './webshops';

const tags = [OrganizationTag.create({ id: 'tag', name: 'Tag' }), OrganizationTag.create({ id: 'other-tag', name: 'Other tag' })];
const fullAccessToTag = new Map([[
    PermissionsResourceType.OrganizationTags,
    new Map([['tag', ResourcePermissions.create({ level: PermissionLevel.Full })]]),
]]);

test.each([
    { name: 'full access', permissions: { level: PermissionLevel.Full }, tags, offered: true },
    { name: 'read access', permissions: { level: PermissionLevel.Read }, tags, offered: false },
    { name: 'read access on a platform without tags', permissions: { level: PermissionLevel.Read }, tags: [], offered: false },
    { name: 'read access and full access to a tag', permissions: { level: PermissionLevel.Read, resources: fullAccessToTag }, tags, offered: true },
])('offers the documents of organizations with $name: $offered', ({ permissions, tags, offered }) => {
    const context = new SessionContext(null, Platform.create({ config: PlatformConfig.create({ tags }) }));
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create(permissions) }),
    });
    let builders: UIFilterBuilder[] = [];
    render(defineComponent({
        setup() {
            builders = useGetOrganizationUIFilterBuilders().getOrganizationUIFilterBuilders();
            return () => null;
        },
    }), {
        global: { provide: { $context: context, stamhoofd_app: 'admin' } },
    });

    const names = builders.map(builder => builder.name);
    expect(names).toContain($t('%1Ke'));
    expect(names.includes($t('%tw'))).toBe(offered);
});

test('the webshops table has no organization filters that can reveal personal data', () => {
    const context = new SessionContext(null, Platform.create({}));
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }),
    });
    let builders: UIFilterBuilder[] = [];
    render(defineComponent({
        setup() {
            builders = useGetWebshopUIFilterBuilders().getWebshopUIFilterBuilders();
            return () => null;
        },
    }), {
        global: { provide: { $context: context, stamhoofd_app: 'admin' } },
    });

    const organization = builders.find(builder => builder.name === $t('%1PI')) as GroupUIFilterBuilder;
    const names = organization.builders.map(builder => builder.name);
    for (const personalData of [$t('%1EH'), $t('%K5'), $t('%1Ke'), $t('%tw')]) {
        expect(names).not.toContain(personalData);
    }
    expect(names).toEqual(expect.arrayContaining([$t('%1PI'), $t('%1Os'), $t('%1Jc'), $t('%ZbU')]));
});
