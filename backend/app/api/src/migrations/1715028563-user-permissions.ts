import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { User } from '@stamhoofd/models';
import { UserPermissions } from '@stamhoofd/structures';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment == 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }
    let realUpdate = 0;

    const result = await SeedTools.loop({
        batchSize: 1000,
        query: User.select()
            .whereNot('organizationPermissions', null)
            .whereNot('organizationId', null),
        useTransactionPerBatch: true,
        action: async (admin: User) => {
            if (!admin.organizationPermissions || !admin.organizationId) {
                return;
            }
            const p = UserPermissions.create({});
            p.organizationPermissions.set(admin.organizationId, admin.organizationPermissions);
            admin.permissions = UserPermissions.limitedAdd(
                admin.permissions,
                p,
                admin.organizationId,
            );
            admin.organizationPermissions = null;
            if (
                await admin.save({
                    skipMarkSaved: true,
                    skipSendEvents: true,
                })
            ) {
                realUpdate++;
            }
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Updated permissions of ' + realUpdate + ' users, looped ' + result.total + ' users',
    });

    // Do something here
    return Promise.resolve();
});
