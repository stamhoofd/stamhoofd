import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Organization } from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { Formatter } from '@stamhoofd/utility';
import { WebmasterReport } from '../helpers/WebmasterReport.js';
import { CreditPaymentService } from '../services/CreditPaymentService.js';
import { CreditService } from '../services/CreditService.js';
import { CreditTypeService } from '../services/CreditTypeService.js';
import { registerRootTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

registerRootTenantCron('credits', credits);

let lastRun: Date | null = null;

/**
 * Uses the credits for new charges and warns when they are almost used up. Runs every morning, after the
 * charges of the night (service-fees and members-fees).
 */
async function credits() {
    const now = new Date();
    if (STAMHOOFD.environment !== 'development') {
        const hour = Formatter.luxon(now).hour;
        if (hour < 7 || hour >= 12) {
            return;
        }

        if (lastRun && Formatter.luxon(lastRun).hasSame(Formatter.luxon(now), 'day')) {
            return;
        }
    }

    lastRun = now;
    await WebmasterReport.group('Credits die niet gebruikt kunnen worden', async () => {
        for await (const account of CreditAccount.select().limit(100).all()) {
            await useCredits(account);
        }
    });
}

export async function useCredits(account: CreditAccount) {
    try {
        const sellingOrganization = await Organization.getByID(account.organizationId, true);
        const payingOrganization = await Organization.getByID(account.payingOrganizationId, true);
        if (!payingOrganization.active) {
            return;
        }

        await CreditPaymentService.repair(sellingOrganization, payingOrganization);
        await CreditPaymentService.payOutstanding({ sellingOrganization, payingOrganization });
        await CreditService.warnWhenLow(sellingOrganization, payingOrganization);
        await reportBlocked(account.id, sellingOrganization, payingOrganization);
    } catch (error) {
        // Continue with the other organizations
        void reportException({
            error,
            boundary: 'backend.credits.use',
            logger,
            body: 'Failed to use credits of organization',
        });
    }
}

/**
 * The VAT of the buyer changed, e.g. because a foreign organization added its VAT number. The remaining credits need a
 * credit note and a new invoice with the right VAT.
 */
async function reportBlocked(
    accountId: string,
    sellingOrganization: Organization,
    payingOrganization: Organization,
) {
    const account = await CreditAccount.getByID(accountId, true);
    if (
        account.balance > 0 &&
        account.type !==
            CreditTypeService.getForOrganization(sellingOrganization, payingOrganization)
    ) {
        WebmasterReport.report(
            payingOrganization.name + ' heeft credits met een andere btw',
            Formatter.price(account.balance) +
                ' credits kunnen niet gebruikt worden, omdat de btw-regeling veranderd is. Maak een creditnota voor dit saldo en een nieuwe factuur met de juiste btw.',
        );
    }
}
