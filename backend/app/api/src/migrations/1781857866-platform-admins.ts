import { logs, SeverityNumber } from '@opentelemetry/api';
import { column, Migration } from '@stamhoofd/node-database';
import { User } from '@stamhoofd/models';
import { QueryableModel } from '@stamhoofd/node-sql';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Permissions, UserPermissions } from '@stamhoofd/structures';

const logger = logs.getLogger('@stamhoofd/backend');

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
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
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
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Migration skipped: admins table does not exist',
            });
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

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Converting platform administrator',
        });

        // Delete all existing users with this email address
        const deleted = await User.delete().where('email', email);
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Deleted ' + deleted.affectedRows + ' users to migrate to new platform user',
        });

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

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Created platform administrator',
        });
    }
});
