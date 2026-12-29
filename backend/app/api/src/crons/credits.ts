import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Organization } from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { Formatter } from '@stamhoofd/utility';
import { CreditPaymentService } from '../services/CreditPaymentService.js';
import { CreditService } from '../services/CreditService.js';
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
    // An organization has an account per VAT rate
    const done = new Set<string>();
    for await (const account of CreditAccount.select().limit(100).all()) {
        const key = account.organizationId + '-' + account.payingOrganizationId;
        if (!done.has(key)) {
            done.add(key);
            await useCredits(account);
        }
    }
}

export async function useCredits(
    account: Pick<CreditAccount, 'organizationId' | 'payingOrganizationId'>,
) {
    try {
        const sellingOrganization = await Organization.getByID(account.organizationId, true);
        const payingOrganization = await Organization.getByID(account.payingOrganizationId, true);
        if (!payingOrganization.active) {
            return;
        }

        await CreditPaymentService.repair(sellingOrganization, payingOrganization);
        await CreditPaymentService.payOutstanding({ sellingOrganization, payingOrganization });
        await CreditService.warnWhenLow(sellingOrganization, payingOrganization);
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
