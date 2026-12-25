import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Permissions, Platform, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import type { UIFilterBuilder } from '../UIFilter';
import { useDocumentTemplateUIFilterBuilders } from './document-templates';

test.each([
    { app: 'admin', level: PermissionLevel.Full, offered: true },
    { app: 'admin', level: PermissionLevel.Read, offered: false },
    { app: 'dashboard', level: PermissionLevel.None, offered: true },
])('offers the name and creation date in the $app with platform access $level: $offered', ({ app, level, offered }) => {
    const context = new SessionContext(null, Platform.create({}));
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level }) }),
    });
    let builders: UIFilterBuilder[] = [];
    render(defineComponent({
        setup() {
            builders = useDocumentTemplateUIFilterBuilders();
            return () => null;
        },
    }), {
        global: { provide: { $context: context, stamhoofd_app: app } },
    });

    const names = builders.map(builder => builder.name);
    expect(names).toContain($t('%1Ic'));
    expect(names.includes($t('%1Os'))).toBe(offered);
    expect(names.includes($t('%1JJ'))).toBe(offered);
});
