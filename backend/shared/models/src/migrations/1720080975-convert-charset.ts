import { logs, SeverityNumber } from '@opentelemetry/api';
import { Database, Migration } from '@stamhoofd/node-database';
import { LoggingTools } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/models');

export default new Migration(async () => {
    if (
        STAMHOOFD.userMode === 'platform' &&
        (STAMHOOFD.environment === 'production' || STAMHOOFD.environment === 'staging')
    ) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped convert charset for userMode platform in production.',
        });
        return;
    }

    const tables = [
        '_members_users',
        'balance_item_payments',
        'balance_items',
        'buckaroo_payments',
        'cities',
        'document_templates',
        'documents',
        'email_templates',
        'email_verification_codes',
        'groups',
        'images',
        'members',
        'migrations',
        'mollie_payments',
        'mollie_tokens',
        'organization_registration_periods',
        'organizations',
        'password_tokens',
        'payconiq_payments',
        'payments',
        'platform',
        'postal_codes',
        'provinces',
        'register_codes',
        'registration_periods',
        'registrations',
        'stamhoofd_credits',
        'stamhoofd_invoices',
        'stamhoofd_packages',
        'stamhoofd_pending_invoices',
        'streets',
        'stripe_accounts',
        'stripe_checkout_sessions',
        'stripe_payment_intents',
        'tokens',
        'used_register_codes',
        'users',
        'webshop_discount_codes',
        'webshop_orders',
        'webshop_tickets',
        'webshops',
    ];

    const progressLogger = LoggingTools.createProgressLogger(tables.length, {
        tag: 'convert tables charset',
    });

    for (const table of tables) {
        await convertTable(table);
        progressLogger.update();
    }

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Start set database charset.' });
    await Database.statement('ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;');
});

async function convertTable(name: string): Promise<void> {
    await Database.beginTransaction(async () => {
        await Database.statement('set foreign_key_checks=0;');

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Start converting table charset',
        });
        await Database.statement(
            'ALTER TABLE `' +
                name +
                '` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
        );

        await Database.statement('set foreign_key_checks=1;');
    });
}
