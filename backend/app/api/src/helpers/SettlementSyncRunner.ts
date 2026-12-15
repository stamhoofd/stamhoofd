import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { AbortSignal } from '@stamhoofd/queues';
import { PaymentProvider } from '@stamhoofd/structures';

import { MollieSettlementSyncRunner } from './MollieSettlementSyncRunner.js';
import type { SettlementSyncSummary } from './ProviderSettlementSyncRunner.js';
import type { StripeSyncOptions } from './StripeSettlementSyncRunner.js';
import { StripeSettlementSyncRunner } from './StripeSettlementSyncRunner.js';
import { WebmasterReport } from './WebmasterReport.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Runs a full settlement sync over a period by wiring up one runner per provider, all sharing one
 * summary, one progress callback and one problem report. Provider-specific configuration is opaque
 * here: the `stripe` options go to the StripeSettlementSyncRunner constructor verbatim; Mollie
 * needs none. Everything is an upsert, so re-running (the nightly cron and a manual backfill) is
 * cheap.
 */
export class SettlementSyncRunner {
    /**
     * Called after every processed unit of work, to report progress.
     */
    callback: ((summary: SettlementSyncSummary) => void) | null = null;

    async run({
        start = new Date(2025, 0, 1),
        end,
        providers,
        stripe,
        abort = new AbortSignal(),
    }: {
        start?: Date;
        end?: Date | null;
        providers?: PaymentProvider[] | null;
        stripe?: StripeSyncOptions;

        /**
         * Stops the run at the next safe point, and throws what it was aborted with: a caller that
         * treats a completed run as "done for today" may not mistake an interrupted one for it.
         */
        abort?: AbortSignal;
    } = {}): Promise<SettlementSyncSummary> {
        const summary: SettlementSyncSummary = {
            feeMonths: 0,
            failedFeeMonths: 0,
            synced: 0,
            skipped: 0,
            failed: 0,
        };
        const rangeEnd = end ?? new Date();
        const onProgress = () => this.callback?.(summary);

        const includeStripe = !providers || providers.includes(PaymentProvider.Stripe);
        const includeMollie = !providers || providers.includes(PaymentProvider.Mollie);

        // A single cause (a first sync, a bug) fails every payout it touches: report all of them in
        // one email instead of one per payout
        return await WebmasterReport.group('Synchroniseren uitbetalingen', async () => {
            // One provider's outage must not starve the others (or the caller's follow-up
            // reporting): unsynced settlements stay behind with syncedAt null, so the next run picks
            // them up
            if (includeStripe && STAMHOOFD.STRIPE_SECRET_KEY) {
                const runner = new StripeSettlementSyncRunner({
                    secretKey: STAMHOOFD.STRIPE_SECRET_KEY,
                    ...stripe,
                });
                try {
                    await runner.run({ start, end: rangeEnd, summary, onProgress, abort });
                } catch (error) {
                    // An interrupted provider stops the whole run: it didn't fail, and the
                    // providers after it would only be interrupted at their first step too
                    abort.throwIfAborted();

                    void reportException('backend.settlement.stripe', error);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Stripe settlement sync failed',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                    summary.failed += 1;
                }
            }

            if (includeMollie) {
                const runner = new MollieSettlementSyncRunner();
                try {
                    await runner.run({ start, end: rangeEnd, summary, onProgress, abort });
                } catch (error) {
                    abort.throwIfAborted();

                    void reportException('backend.settlement.mollie', error);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Mollie settlement sync failed',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                    summary.failed += 1;
                }
            }

            // A provider that ignores the signal (or a run without providers) may not hand back a
            // summary that reads as a completed run
            abort.throwIfAborted();

            return summary;
        });
    }
}
