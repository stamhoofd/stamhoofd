import { logs, SeverityNumber } from '@opentelemetry/api';
import type { CronJobResult } from '@stamhoofd/crons';
import { Organization, Platform } from '@stamhoofd/models';
import { Formatter } from '@stamhoofd/utility';
import { registerRootTenantCron } from './helpers/registerTenantCron.js';
import { isApplicationFeeInvoicingEnabled } from './helpers/settlementCriteria.js';

import { ApplicationFeeInvoicer } from '../helpers/ApplicationFeeInvoicer.js';

const logger = logs.getLogger('@stamhoofd/backend');

registerRootTenantCron('stripe-invoices', createStripeInvoices, { trackObligation: true });

let lastCheck: { day: string; completed: boolean } | undefined;

/** Keep the daily throttle even if the seller had no company configured. */
async function createStripeInvoices(): Promise<CronJobResult> {
    if (!isApplicationFeeInvoicingEnabled()) {
        return 'disabled';
    }

    // Wait for the next day before doing a new check
    if (lastCheck?.day === Formatter.dateIso(new Date())) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Stripe check done for this day',
        });
        return lastCheck.completed ? 'already_completed' : 'not_configured';
    }

    logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Creating Stripe Invoices' });

    if (!STAMHOOFD.STRIPE_SECRET_KEY) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'No stripe key set' });
        return 'not_configured';
    }

    const membershipOrganizationId = (await Platform.getShared()).membershipOrganizationId;
    if (!membershipOrganizationId) {
        return 'not_configured';
    }

    const membershipOrganization = await Organization.getByID(membershipOrganizationId, true);

    const invoicer = new ApplicationFeeInvoicer({
        secretKey: STAMHOOFD.STRIPE_SECRET_KEY,
    });
    const completed = await invoicer.generateInvoices(membershipOrganization);
    lastCheck = { day: Formatter.dateIso(new Date()), completed };
    if (!completed) {
        return 'not_configured';
    }
}
