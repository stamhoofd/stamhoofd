import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { User } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { NewUser, Permissions, UserPermissions } from '@stamhoofd/structures';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment !== 'development') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped' });
        return;
    }

    // Check if total users is 0
    const hasUser = await User.select().where('id', '!=', '1').first(false);
    if (hasUser) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped, users already exist' });
        return;
    }

    // Create a development user with platform level admin access
    const user = await User.register(
        null, // No organization
        NewUser.create({
            id: '00000000-0000-4000-8000-000000000000',
            firstName: 'Stamhoofd',
            lastName: 'Development',
            email: 'hallo@stamhoofd.be',
            password: 'stamhoofd',
        }),
        { allowPlatform: true },
    );

    if (!user) {
        throw new Error('Failed to create development user');
    }

    user.verified = true;
    user.permissions = UserPermissions.create({
        globalPermissions: Permissions.create({
            level: PermissionLevel.Full,
        }),
    });
    await user.save();

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Created a new development user' });

    // Do something here
    return Promise.resolve();
});
