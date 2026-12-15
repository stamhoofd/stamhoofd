import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';
import { BalanceItemStatus } from '@stamhoofd/structures';

const logger = logs.getLogger('@stamhoofd/models');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    const query = `
        UPDATE
            balance_items
        SET status = ?
        WHERE status IN (?)`;
    await Database.update(query, [BalanceItemStatus.Due, ['Paid', 'Pending']]);

    const q2 = `
        UPDATE
            balance_items
        SET status = ?,
            amount = coalesce(nullif(ROUND(coalesce(pricePaid / nullif(unitPrice, 0), 0)), 0), 1)
        WHERE amount = 0 AND status = ?`;
    await Database.update(q2, [BalanceItemStatus.Canceled, BalanceItemStatus.Due]);
});
