import { logs, SeverityNumber } from '@opentelemetry/api';
import { WebshopUitpasNumber } from '@stamhoofd/models';
import { Database, Migration } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

const logger = logs.getLogger('@stamhoofd/backend');

function throwIfShuttingDown() {
    if (QueryableModel.shutdownMigrations) {
        throw new Error('Stopping migration gracefully');
    }
}

/**
 * Marks the UiTPAS ticket sales that couldn't be canceled or registered before we kept track of that, so an administrator
 * can try again. New orders are placed in the meantime, so this only fills in what is still empty for older orders.
 */
async function markFailedTicketSales() {
    const before = new Date();

    // The order was canceled, the number was removed from it, or a newer ticket sale replaced this one
    const [notCanceled] = await Database.instance.select(
        `SELECT DISTINCT \`sale\`.\`id\` FROM \`webshop_uitpas_numbers\` AS \`sale\`
        JOIN \`webshop_orders\` AS \`order\` ON \`order\`.\`id\` = \`sale\`.\`orderId\`
        LEFT JOIN \`webshop_uitpas_numbers\` AS \`newer\` ON \`newer\`.\`orderId\` = \`sale\`.\`orderId\`
            AND \`newer\`.\`uitpasNumber\` = \`sale\`.\`uitpasNumber\`
            AND \`newer\`.\`uitpasEventUrl\` = \`sale\`.\`uitpasEventUrl\`
            AND \`newer\`.\`ticketSaleId\` IS NOT NULL
            AND \`newer\`.\`registeredAt\` > \`sale\`.\`registeredAt\`
        WHERE \`sale\`.\`ticketSaleId\` IS NOT NULL
            AND \`sale\`.\`cancellationFailedAt\` IS NULL
            AND \`order\`.\`createdAt\` < ?
            AND (\`order\`.\`status\` IN ('Canceled', 'Deleted')
                OR \`newer\`.\`id\` IS NOT NULL
                OR \`order\`.\`data\` NOT LIKE CONCAT('%', \`sale\`.\`uitpasNumber\`, '%'))`,
        [before],
    );
    for (const { sale } of notCanceled) {
        throwIfShuttingDown();
        await WebshopUitpasNumber.update()
            .set('cancellationFailedAt', new Date())
            .where('id', sale.id as string)
            .where('cancellationFailedAt', null)
            .update();
    }

    // We don't know whether UiTPAS registered these
    const [notRegistered] = await Database.instance.select(
        `SELECT \`sale\`.\`id\`, \`order\`.\`createdAt\` FROM \`webshop_uitpas_numbers\` AS \`sale\`
        JOIN \`webshop_orders\` AS \`order\` ON \`order\`.\`id\` = \`sale\`.\`orderId\`
        WHERE \`sale\`.\`ticketSaleId\` IS NULL
            AND \`sale\`.\`uitpasEventUrl\` IS NOT NULL
            AND \`sale\`.\`uitpasTariffId\` IS NOT NULL
            AND \`sale\`.\`registrationUnknownSince\` IS NULL
            AND \`order\`.\`createdAt\` < ?`,
        [before],
    );
    for (const { sale, order } of notRegistered) {
        throwIfShuttingDown();
        await WebshopUitpasNumber.update()
            .set('registrationUnknownSince', order.createdAt as Date)
            .where('id', sale.id as string)
            .where('ticketSaleId', null)
            .where('registrationUnknownSince', null)
            .update();
    }

    return { notCanceled: notCanceled.length, notRegistered: notRegistered.length };
}

export default new Migration(async () => {
    const { notCanceled, notRegistered } = await markFailedTicketSales();
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: `Marked ${notCanceled} UiTPAS ticket sales that were not canceled and ${notRegistered} that were not registered.`,
    });
});
