import { column, Migration } from '@stamhoofd/node-database';
import { User } from '@stamhoofd/models';
import { QueryableModel } from '@stamhoofd/node-sql';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Permissions, UserPermissions } from '@stamhoofd/structures';

export class Admin extends QueryableModel {
    static table = 'admins';

    // Columns
    @column({
        primary: true,
        type: 'string',
    })
    id!: string;

    @column({ type: 'string' })
    email: string;

    @column({ type: 'string' })
    password?: string;

    @column({
        type: 'datetime',
        beforeSave(old?: Date) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        Migration.output.log('skipped in tests');
        return;
    }

    if (STAMHOOFD.platformName !== 'stamhoofd') {
        return;
    }

    if (STAMHOOFD.userMode !== 'organization') {
        return;
    }

    try {
        await Admin.select().first(false);
    } catch (e) {
        if (e.code === 'ER_NO_SUCH_TABLE') {
            Migration.output.error('Migration skipped: admins table does not exist');
            return;
        }
        throw e;
    }

    for await (const admin of Admin.select().all()) {
        if (!admin.password) {
            continue;
        }
        const email = admin.email;

        if (!email || !email.includes('@')) {
            continue;
        }

        Migration.output.log('Converting platform administrator');

        // Delete all existing users with this email address
        const deleted = await User.delete().where('email', email);
        Migration.output.log(
            'Deleted ' + deleted.affectedRows + ' users to migrate to new platform user',
        );

        const user = new User();
        user.email = email;
        user.password = admin.password;

        user.organizationId = null;
        user.permissions = UserPermissions.create({
            globalPermissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        });

        user.createdAt = admin.createdAt;
        user.updatedAt = new Date();
        user.verified = true;

        await user.save();

        Migration.output.log('Created platform administrator');
    }
});
