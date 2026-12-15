import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { User } from '@stamhoofd/models';

const logger = logs.getLogger('@stamhoofd/backend');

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

    if (STAMHOOFD.environment !== 'production') {
        return;
    }

    // Replaced with new global admins
    await User.delete().where('email', 'hallo@stamhoofd.be');
    await User.delete().where('email', 'hallo@stamhoofd.nl');
});
