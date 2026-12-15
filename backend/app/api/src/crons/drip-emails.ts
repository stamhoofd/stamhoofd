import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { registerRootTenantCron } from './helpers/registerTenantCron.js';
import { Organization } from '@stamhoofd/models';
import { OrganizationEmailService } from '../services/OrganizationEmailService.js';
import { isOutside } from './helpers/isOutside.js';
import { useSavedIterator } from './helpers/useSavedIterator.js';

const logger = logs.getLogger('@stamhoofd/backend');

const { iterate, isHoursAgo } = useSavedIterator(
    () => {
        return Organization.select();
    },
    { limit: 10, maxQueries: 5 },
);

async function checkDrips() {
    if (STAMHOOFD.environment === 'development') {
        // For now reenabled on development for testing
        // return;
    }

    if (STAMHOOFD.userMode === 'platform') {
        return;
    }

    // Only send emails between 8:00 - 18:00 CET
    if (isOutside('08:00', '18:00') && STAMHOOFD.environment === 'production') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skip Drip check: outside hours',
        });
        return;
    }

    if (!isHoursAgo(6)) {
        return;
    }

    // Get the next x organization to send e-mails for
    for await (const organization of iterate()) {
        try {
            await OrganizationEmailService.checkDrips(organization);
        } catch (e) {
            void reportException('backend.drip_email.check', e);
            logger.emit({
                body: 'Failed to check drip email',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }
}

if (STAMHOOFD.userMode !== 'platform') {
    registerRootTenantCron('checkDrips', checkDrips);
}
