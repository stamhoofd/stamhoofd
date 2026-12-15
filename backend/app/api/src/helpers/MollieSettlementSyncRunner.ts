import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { MollieToken } from '@stamhoofd/models';

import { SettlementService } from '../services/SettlementService.js';
import { MollieSettlementSync } from './MollieSettlementSync.js';
import type {
    ProviderSettlementSyncRunner,
    ProviderSyncRunOptions,
} from './ProviderSettlementSyncRunner.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Walks every Mollie account: the platform's own account first, then all organization tokens.
 * No constructor configuration: Mollie has no platform-wide credential — tokens are per account
 * (STAMHOOFD.MOLLIE_ORGANIZATION_TOKEN for the platform, a MollieToken row per organization).
 */
export class MollieSettlementSyncRunner implements ProviderSettlementSyncRunner {
    async run({ start, end, summary, onProgress, abort }: ProviderSyncRunOptions): Promise<void> {
        abort.throwIfAborted();
        const accessToken = STAMHOOFD.MOLLIE_ORGANIZATION_TOKEN;
        if (!accessToken) {
            const error = new Error('Missing Mollie organization token');
            void reportException('backend.settlement.mollie.token', error);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: error.message,
            });
        } else {
            try {
                // The platform's own Mollie account belongs to the membership organization, but a
                // platform without one must not block the per-organization tokens
                const token = new MollieToken();
                token.organizationId = await SettlementService.getPlatformOrganizationId();
                token.accessToken = accessToken;
                // A plain access token without a refresh flow: the future expiry keeps
                // refreshIfNeeded from attempting one
                token.expiresOn = new Date(new Date().getTime() + 24 * 60 * 60 * 1000);
                await new MollieSettlementSync({ token }).syncSettlements({
                    start,
                    end,
                    summary,
                    abort,
                });
            } catch (error) {
                // An interrupted account is not a failing account
                abort.throwIfAborted();

                void reportException('backend.settlement.mollie.platform', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Platform Mollie settlement sync failed',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
                summary.failed += 1;
            }
            onProgress?.();
        }

        const mollieTokens = await MollieToken.all();
        for (const token of mollieTokens) {
            abort.throwIfAborted();

            // Tokens created before the settlements permission was added to the OAuth scope
            // cannot read settlements
            if (token.createdAt < new Date(2021, 8 /* september! */, 8)) {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Skipped mollie token that is too old',
                });
                continue;
            }

            try {
                await new MollieSettlementSync({ token }).syncSettlements({
                    start,
                    end,
                    summary,
                    abort,
                });
            } catch (error) {
                abort.throwIfAborted();

                void reportException('backend.settlement.mollie.organization', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Organization Mollie settlement sync failed',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
                summary.failed += 1;
            }
            onProgress?.();
        }
    }
}
