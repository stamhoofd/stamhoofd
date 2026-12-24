import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { MollieToken } from '@stamhoofd/models';
import { MolliePayment, Payment } from '@stamhoofd/models';
import { PaymentSettlement } from '@stamhoofd/models/models/PaymentSettlement.js';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { SettlementCharge } from '@stamhoofd/models/models/SettlementCharge.js';
import type { AbortSignal } from '@stamhoofd/queues';
import { PaymentProvider } from '@stamhoofd/structures';
import { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { Formatter } from '@stamhoofd/utility';
import axios from 'axios';
import type { AxiosResponse } from 'axios';

import { SettlementService } from '../services/SettlementService.js';
import { measurePaymentProviderRequest } from './PaymentProviderMetrics.js';
import type { SettlementSyncSummary } from './ProviderSettlementSyncRunner.js';

const logger = logs.getLogger('@stamhoofd/backend');

function reportInvalidResponse(error: Error) {
    void reportException({
        error,
        boundary: 'backend.settlement.mollie.response',
        logger,
        body: error.message,
    });
}

type MollieSettlement = {
    id: string;
    reference: string;
    createdAt: string;
    settledAt: string;
    status: 'open' | 'pending' | 'paidout' | 'failed';
    amount: {
        currency: string;
        value: string;
    };

    /**
     * One entry per calendar month of the transactions, by year and month: `{ '2026': { '01': … } }`.
     */
    periods?: Record<string, Record<string, MollieSettlementPeriod>> | null;
};

type MollieSettlementPeriod = {
    /**
     * The number of the invoice that bills the costs of this month. Null until Mollie creates it.
     */
    invoiceReference?: string | null;
};

type MollieAmount = {
    currency: string;
    value: string;
};

type MollieBalanceTransaction = {
    id: string;
    type: string;
    createdAt: string;

    /**
     * Everything Mollie withheld from the movement (negative): fees, but also reserves, partner
     * commissions and loan repayments. `deductionDetails` separates those.
     */
    deductions?: MollieAmount | null;
    deductionDetails?: {
        fees?: MollieAmount | null;
    } | null;

    /**
     * What the movement added to (positive) or took from (negative) the balance.
     */
    resultAmount?: MollieAmount | null;
    context?: {
        paymentId?: string;
        refundId?: string;
        chargebackId?: string;

        /**
         * On an outgoing transfer, or one that was undone: the settlement it paid out.
         */
        settlementId?: string;

        /**
         * On a managed fee: which fee it is.
         */
        feeType?: string;
    } | null;
};

/**
 * The balance transactions that pay the account a partner commission. Mollie's documentation only
 * names the fee type, so both spellings are accepted: a transaction of that type, and a managed fee
 * with that fee type.
 */
const PARTNER_COMMISSION = 'partner-commission';
const MANAGED_FEE_TYPES = ['managed-fee', 'returned-managed-fee'];

/**
 * A payout that didn't reach the bank account: its amount is back on the balance.
 */
const UNDONE_TRANSFER_TYPES = ['canceled-outgoing-transfer', 'returned-transfer'];

function isPartnerCommission(transaction: MollieBalanceTransaction): boolean {
    if (transaction.type === PARTNER_COMMISSION) {
        return true;
    }
    return (
        MANAGED_FEE_TYPES.includes(transaction.type) &&
        transaction.context?.feeType === PARTNER_COMMISSION
    );
}

/**
 * A transaction is paid out in the first settlement that closes after its funds became available,
 * so it can occur before the previous settlement was paid out: by the payout delay plus the
 * settlement delay of some payment methods (a few business days). The fee walk looks this much
 * further back than the previous payout.
 */
const TRANSACTION_FEE_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Mollie bills the costs of a month after that month, so the invoice of a payout can appear after
 * the payout left the synced window. Payouts settled this long before the window still get theirs.
 */
const INVOICE_LOOKBACK_MS = 62 * 24 * 60 * 60 * 1000;

const CHARGE_BATCH_SIZE = 500;

/**
 * The payouts one settlement walk stored: the only ones that have lines to attach fees to.
 */
type WalkedSettlementRange = {
    newestSettledAt: Date;

    /**
     * Payout of the settlement before the oldest walked one, null when that was the account's
     * first. Its transactions are the newest that cannot belong to a walked settlement.
     */
    previousSettledAt: Date | null;
};

/**
 * Everything one settlement walk needs to share between the resource pages.
 */
type SettlementSyncState = {
    settlementRow: Settlement;

    transactionCount: 0;

    /**
     * Stops the walk at the next entry (a restart).
     */
    abort: AbortSignal;
};

/**
 * Same expression as the legacy blob write, so the two can never disagree (euros → 4-decimal
 * platform units).
 */
function mollieAmountToUnits(value: string): number {
    return Math.round(parseFloat(value) * 100) * 100;
}

function getMollieSettlementStatus(status: MollieSettlement['status']): SettlementStatus {
    switch (status) {
        case 'paidout':
            return SettlementStatus.Paid;
        case 'failed':
            return SettlementStatus.Failed;
        default:
            return SettlementStatus.Pending;
    }
}

/**
 * The months of a settlement, each with the invoice that bills its costs.
 */
function getPeriods(settlement: MollieSettlement) {
    return Object.entries(settlement.periods ?? {}).flatMap(([year, months]) =>
        Object.entries(months).map(([month, { invoiceReference }]) => ({
            key: year + '-' + month.padStart(2, '0'),
            invoiceReference: invoiceReference ?? null,
        })),
    );
}

function hasInvoiceReference(settlement: MollieSettlement): boolean {
    return getPeriods(settlement).some((period) => period.invoiceReference !== null);
}

/**
 * The invoice that bills a cost of this settlement. Null when Mollie didn't create it yet, or when
 * it is unclear which month of the settlement the cost is in.
 */
function getInvoiceReference(settlement: MollieSettlement, occurredAt: Date): string | null {
    const periods = getPeriods(settlement);
    const key = Formatter.luxon(occurredAt).toFormat('yyyy-MM');
    const period = periods.length === 1 ? periods[0] : periods.find((p) => p.key === key);

    return period?.invoiceReference ?? null;
}

/**
 * Both payments (tr_...) and refunds (re_...) settled in a settlement are matched to a local
 * payment through the mollieId of their MolliePayment link, so we only need their id here.
 */
type MollieSettlementEntryJSON = {
    id: string;
};

/** Each page embeds the collection requested by the current settlement walk. */
type MolliePage<T> = {
    _embedded: T;
    _links: { next?: { href: string } | null };
};

/**
 * Walks the settlements of one Mollie account: payments, refunds and chargebacks become
 * payment_settlements rows, and the legacy blob is written in the same pass. A second walk over
 * the balance transactions of the same period stores the fee Mollie deducted per transaction as a
 * settlement_charges row (the balance API has no date or settlement filter, so the walk pages
 * newest-first from now down to that period). Every row written belongs to the organization that
 * owns the token's account.
 */
export class MollieSettlementSync {
    private token: MollieToken;

    constructor({ token }: { token: MollieToken }) {
        this.token = token;
    }

    async syncSettlements({
        start,
        end = new Date(),
        summary,
        abort,
    }: {
        start: Date;
        end?: Date;
        summary?: SettlementSyncSummary;
        abort?: AbortSignal;
    }): Promise<void> {
        // Fees attach to the settlement lines the first walk stores
        const listed: MollieSettlement[] = [];
        const range = await this.#walkSettlements({ start, end, summary, abort }, listed);
        if (range) {
            await this.#syncTransactionFees({ range, abort });
        }

        await this.#storeInvoiceReferences(
            listed.filter(
                ({ settledAt }) =>
                    settledAt !== null &&
                    new Date(settledAt).getTime() >= start.getTime() - INVOICE_LOOKBACK_MS,
            ),
            abort,
        );
    }

    /**
     * Stores which invoice bills the fees of these settlements, for the fees that don't have one yet.
     */
    async #storeInvoiceReferences(settlements: MollieSettlement[], abort?: AbortSignal) {
        const invoiced = new Map(
            settlements
                .filter(hasInvoiceReference)
                .map((settlement) => [settlement.id, settlement]),
        );
        if (invoiced.size === 0) {
            return;
        }

        const rows = await Settlement.select()
            .where('provider', PaymentProvider.Mollie)
            .where('externalId', [...invoiced.keys()])
            .where('organizationId', this.token.organizationId)
            .fetch();
        if (rows.length === 0) {
            return;
        }
        const settlementsByRowId = new Map(
            rows.map((row) => [row.id, invoiced.get(row.externalId)!]),
        );

        for await (const charges of SettlementCharge.select()
            .where('settlementId', [...settlementsByRowId.keys()])
            .where('type', SettlementChargeType.ProviderTransactionFee)
            .where('providerInvoiceId', null)
            .limit(CHARGE_BATCH_SIZE)
            .allBatched()) {
            abort?.throwIfAborted();

            const chargeIds = new Map<string, string[]>();
            for (const charge of charges) {
                const reference = getInvoiceReference(
                    settlementsByRowId.get(charge.settlementId!)!,
                    charge.occurredAt,
                );
                if (reference) {
                    chargeIds.set(reference, [...(chargeIds.get(reference) ?? []), charge.id]);
                }
            }

            for (const [reference, ids] of chargeIds) {
                await SettlementService.setChargeProviderInvoiceIds(ids, reference);
            }
        }
    }

    /**
     * Walk the settlements newest first, until they settle before `start`. Returns the payouts
     * that were walked, null when none settled in the window. `listed` receives every settlement
     * Mollie returned, also those outside the window.
     */
    async #walkSettlements(
        {
            start,
            end,
            summary,
            abort,
        }: {
            start: Date;
            end: Date;
            summary?: SettlementSyncSummary;
            abort?: AbortSignal;
        },
        listed: MollieSettlement[],
    ): Promise<WalkedSettlementRange | null> {
        let url: string | null = 'https://api.mollie.com/v2/settlements?limit=250';
        let range: WalkedSettlementRange | null = null;

        while (url) {
            abort?.throwIfAborted();

            const request = await this.#get<{ settlements: MollieSettlement[] }>(url);

            if (request.status !== 200) {
                reportInvalidResponse(new Error('Failed to fetch Mollie settlements'));
                return range;
            }

            const settlements: MollieSettlement[] | undefined = request.data._embedded?.settlements;
            if (!settlements) {
                reportInvalidResponse(new Error('Unreadable Mollie settlements'));
                return range;
            }
            listed.push(...settlements);

            for (const settlement of settlements) {
                abort?.throwIfAborted();

                if (settlement.settledAt === null) {
                    // Skip: this is the open settlement
                    continue;
                }

                const settledAt = new Date(settlement.settledAt);

                if (isNaN(settledAt.getTime())) {
                    reportInvalidResponse(new Error('Invalid Mollie settlement date'));
                    continue;
                }

                if (settledAt.getTime() > end.getTime()) {
                    continue;
                }

                if (settledAt.getTime() < start.getTime()) {
                    // The list is newest-first: everything from here on settled before the window
                    if (range) {
                        range.previousSettledAt = settledAt;
                    }
                    return range;
                }

                if (!range) {
                    range = { newestSettledAt: settledAt, previousSettledAt: null };
                }

                try {
                    await SettlementService.lock(
                        PaymentProvider.Mollie,
                        settlement.id,
                        (signal) => this.#syncSettlement(settlement, signal),
                        { abort },
                    );
                    if (summary) {
                        summary.synced += 1;
                    }
                } catch (e) {
                    // An interrupted settlement is not a failing settlement
                    abort?.throwIfAborted();

                    void reportException({
                        error: e,
                        boundary: 'backend.settlement.mollie.sync',
                        logger,
                        body: 'Mollie settlement sync failed',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                    if (summary) {
                        summary.failed += 1;
                    }
                }
            }

            const next: string | undefined = request.data._links?.next?.href;
            url = settlements.length > 0 && next ? next : null;
        }

        return range;
    }

    /**
     * Refresh the token before timing each page so token requests are measured separately.
     */
    async #get<T>(url: string): Promise<AxiosResponse<MolliePage<T>>> {
        await this.token.refreshIfNeeded();
        const config = {
            headers: {
                Authorization: 'Bearer ' + this.token.accessToken,
            },
        };
        return await measurePaymentProviderRequest('mollie', () =>
            axios.get<MolliePage<T>>(url, config),
        );
    }

    async #syncSettlement(settlement: MollieSettlement, abort: AbortSignal) {
        const settlementRow = await SettlementService.upsertSettlement({
            provider: PaymentProvider.Mollie,
            externalId: settlement.id,
            stripeAccountId: null,
            organizationId: this.token.organizationId,
            reference: settlement.reference,
            amount: mollieAmountToUnits(settlement.amount.value),
            status: getMollieSettlementStatus(settlement.status),
            settledAt: new Date(settlement.settledAt),
        });

        const state: SettlementSyncState = {
            settlementRow,
            transactionCount: 0,
            abort,
        };

        try {
            // Regular payments settled in this settlement
            await this.#syncResource(settlement, 'payments', state);

            // Refunds settled in this settlement. These are negative entries linked to a refund payment
            // (created by the mollie-refunds cron), so we can set their settlement metadata too.
            await this.#syncResource(settlement, 'refunds', state);

            // Chargebacks settled in this settlement. Like refunds, these are negative entries linked to a
            // chargeback payment (created by the mollie-chargebacks cron).
            await this.#syncResource(settlement, 'chargebacks', state);

            await SettlementService.finishSync(settlementRow, {
                transactionCount: state.transactionCount,
            });
        } catch (e) {
            // A walk that was interrupted stored only part of the settlement: it has to be walked
            // again, but it didn't fail
            if (abort.isAborted) {
                await SettlementService.markSyncInterrupted(settlementRow);
            } else {
                await SettlementService.markSyncFailed(settlementRow);
            }
            throw e;
        }
    }

    /**
     * Stores the fee of every settled payment, refund and chargeback and the partner commissions,
     * then recounts the settlements that gained charges: their finishSync ran before they existed.
     */
    async #syncTransactionFees({
        range,
        abort,
    }: {
        range: WalkedSettlementRange;
        abort?: AbortSignal;
    }): Promise<void> {
        const touchedSettlementIds = new Set<string>();

        try {
            await this.#walkTransactionFees({ range, abort }, touchedSettlementIds);
        } catch (e) {
            // Recount what was stored before the walk broke, without hiding what broke it
            await SettlementService.refreshTotalsForIds([...touchedSettlementIds]).catch(
                (error) => {
                    void reportException({
                        error,
                        boundary: 'backend.settlement.mollie.totals',
                        logger,
                        body: 'Failed to refresh Mollie settlement totals',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                },
            );
            throw e;
        }

        await SettlementService.refreshTotalsForIds([...touchedSettlementIds]);
    }

    /**
     * Walk the balance transactions newest first, skipping those after the newest walked payout
     * (they belong to the open settlement), until they occur before the previous payout minus the
     * lookback. Without a previous payout the walk reaches the end of the list.
     */
    async #walkTransactionFees(
        { range, abort }: { range: WalkedSettlementRange; abort?: AbortSignal },
        touchedSettlementIds: Set<string>,
    ): Promise<void> {
        const oldest = range.previousSettledAt
            ? new Date(range.previousSettledAt.getTime() - TRANSACTION_FEE_LOOKBACK_MS)
            : null;
        let url: string | null =
            'https://api.mollie.com/v2/balances/primary/transactions?limit=250';

        // The payout of the last transfer the walk passed. The list is newest-first, so a commission
        // that follows was on the balance when that transfer emptied it: unlike payments, commissions
        // have no payout delay
        let payout: Settlement | null = null;

        // Payouts of which the money came back on the balance, with the payout that paid it out again.
        // A commission already stored on such a payout only moves when a walk still reaches it
        const undonePayouts = new Map<string, Settlement | null>();

        while (url) {
            abort?.throwIfAborted();

            const request = await this.#get<{ balance_transactions: MollieBalanceTransaction[] }>(
                url,
            );

            if (request.status !== 200) {
                reportInvalidResponse(new Error('Failed to fetch Mollie balance transactions'));
                return;
            }

            const transactions: MollieBalanceTransaction[] | undefined =
                request.data._embedded?.balance_transactions;
            if (!transactions) {
                reportInvalidResponse(new Error('Unreadable Mollie balance transactions'));
                return;
            }

            for (const transaction of transactions) {
                abort?.throwIfAborted();

                const createdAt = new Date(transaction.createdAt);

                if (isNaN(createdAt.getTime())) {
                    reportInvalidResponse(new Error('Invalid Mollie balance transaction date'));
                    continue;
                }

                const transferredSettlementId = transaction.context?.settlementId;

                if (UNDONE_TRANSFER_TYPES.includes(transaction.type) && transferredSettlementId) {
                    undonePayouts.set(transferredSettlementId, payout);
                    continue;
                }

                if (transaction.type === 'outgoing-transfer') {
                    const paidOutAgainIn = undonePayouts.get(transferredSettlementId ?? '');
                    payout =
                        paidOutAgainIn === undefined
                            ? await this.#getStoredSettlement(transferredSettlementId)
                            : paidOutAgainIn;
                    continue;
                }

                if (createdAt.getTime() > range.newestSettledAt.getTime()) {
                    continue;
                }

                if (oldest && createdAt.getTime() < oldest.getTime()) {
                    // The list is newest-first: everything from here on was paid out before the walked settlements
                    return;
                }

                if (isPartnerCommission(transaction)) {
                    await this.#storePartnerCommission(
                        transaction,
                        createdAt,
                        payout,
                        touchedSettlementIds,
                    );
                    continue;
                }

                await this.#storeTransactionFee(transaction, createdAt, touchedSettlementIds);
            }

            const next: string | undefined = request.data._links?.next?.href;
            url = transactions.length > 0 && next ? next : null;
        }
    }

    /**
     * The stored payout of this account with this Mollie id. Null when it isn't stored: it settled
     * outside the walked window.
     */
    async #getStoredSettlement(externalId: string | undefined): Promise<Settlement | null> {
        if (!externalId) {
            return null;
        }
        return await Settlement.select()
            .where('provider', PaymentProvider.Mollie)
            .where('externalId', externalId)
            .where('organizationId', this.token.organizationId)
            .first(false);
    }

    /**
     * Store a commission Mollie paid this account as a charge on the payout it was paid out in. It
     * was earned on payments of other accounts, so it is not linked to a payment here.
     */
    async #storePartnerCommission(
        transaction: MollieBalanceTransaction,
        createdAt: Date,
        payout: Settlement | null,
        touchedSettlementIds: Set<string>,
    ) {
        // No payout: the commission is still on the balance, or its payout isn't stored yet and a
        // later walk revisits this transaction
        if (!payout) {
            return;
        }

        const amount = mollieAmountToUnits(transaction.resultAmount?.value ?? '0');
        if (amount === 0) {
            return;
        }

        await SettlementService.upsertCharge({
            type: SettlementChargeType.PartnerCommission,
            externalId: transaction.id,
            amount,
            settlementId: payout.id,
            organizationId: payout.organizationId,
            occurredAt: createdAt,
        });
        touchedSettlementIds.add(payout.id);
    }

    /**
     * The settled entry a balance transaction belongs to. Every other transaction type (transfers,
     * reserves, corrections, ...) is ignored for now.
     */
    #getTransactionEntryId(transaction: MollieBalanceTransaction): string | null {
        switch (transaction.type) {
            case 'payment':
                return transaction.context?.paymentId ?? null;
            case 'refund':
                return transaction.context?.refundId ?? null;
            case 'chargeback':
                return transaction.context?.chargebackId ?? null;
            default:
                return null;
        }
    }

    /**
     * Store the fee Mollie deducted for one settled entry: a charge on the settlement the entry
     * was paid out in, linked to the local payment.
     */
    async #storeTransactionFee(
        transaction: MollieBalanceTransaction,
        createdAt: Date,
        touchedSettlementIds: Set<string>,
    ) {
        const entryId = this.#getTransactionEntryId(transaction);
        if (!entryId) {
            return;
        }

        // Reserves, commissions and repayments are not costs of this entry; a transaction without
        // the breakdown carries its whole deduction as fees
        const amount = mollieAmountToUnits(
            transaction.deductionDetails?.fees?.value ?? transaction.deductions?.value ?? '0',
        );
        if (amount === 0) {
            return;
        }

        // No line: the entry belongs to a different system on the same account, or its settlement
        // isn't stored yet and a later walk revisits this transaction
        const line = await PaymentSettlement.select().where('externalId', entryId).first(false);
        if (!line) {
            return;
        }

        await SettlementService.upsertCharge({
            type: SettlementChargeType.ProviderTransactionFee,
            externalId: transaction.id,
            amount,
            settlementId: line.settlementId,
            paymentId: line.paymentId,
            organizationId: line.organizationId,
            occurredAt: createdAt,
        });
        touchedSettlementIds.add(line.settlementId);

        const payment = await Payment.getByID(line.paymentId);
        if (payment) {
            payment.transferFee = -amount;
            await payment.save();
        }
    }

    /**
     * Loop over all entries (payments, refunds or chargebacks) that are part of a settlement and set the
     * settlement metadata on the matching local payment. Every resource exposes its entries under
     * `_embedded[resource]` and uses the same pagination, so they share this logic.
     */
    async #syncResource(
        settlement: MollieSettlement,
        resource: 'payments' | 'refunds' | 'chargebacks',
        state: SettlementSyncState,
        fromId?: string,
    ) {
        const limit = 250;

        const request = await this.#get<Record<typeof resource, MollieSettlementEntryJSON[]>>(
            'https://api.mollie.com/v2/settlements/' +
                settlement.id +
                '/' +
                resource +
                '?limit=' +
                limit +
                (fromId ? '&from=' + encodeURIComponent(fromId) : ''),
        );

        if (request.status === 200) {
            const entries = request.data._embedded[resource];

            for (const entry of entries) {
                // Between two entries is a safe point to stop: the settlement only claims to be
                // synced after the sweep, so an interrupted walk is re-walked from the start
                state.abort.throwIfAborted();

                await this.#applySettlementToPayment(settlement, entry.id, state);
            }

            // Check next page
            if (request.data._links.next && entries.length > 0) {
                await this.#syncResource(
                    settlement,
                    resource,
                    state,
                    entries[entries.length - 1].id,
                );
            }
        } else {
            reportInvalidResponse(new Error('Failed to fetch Mollie settlement transactions'));
        }
    }

    /**
     * Find the local payment linked to a Mollie payment or refund id and store the settlement metadata.
     * Entries without a local payment belong to a different system on the same Mollie account: they are
     * skipped, and the settlement's unexplainedAmount shows the gap.
     */
    async #applySettlementToPayment(
        settlement: MollieSettlement,
        mollieId: string,
        state: SettlementSyncState,
    ) {
        // Search payment
        state.transactionCount += 1;
        const mps = await MolliePayment.where({ mollieId });
        if (mps.length === 1) {
            const mp = mps[0];
            const payment = await Payment.getByID(mp.paymentId);
            if (payment) {
                // A payment is only ever settled by the payouts of its own organization. The
                // platform's own Mollie account can reach payments of other systems on the same
                // token, and those may not be linked here
                if (payment.organizationId !== state.settlementRow.organizationId) {
                    logger.emit({
                        severityNumber: SeverityNumber.DEBUG,
                        body: 'Skipped Mollie settlement payment from another organization',
                    });
                    return;
                }

                await SettlementService.upsertPaymentLine(state.settlementRow, {
                    paymentId: payment.id,
                    amount: payment.price,
                    externalId: mollieId,
                    occurredAt: new Date(settlement.settledAt),
                });

                // The blob is written from the stored rows, so it stays deterministic across
                // re-syncs and keeps its scoping rules in one place
                await SettlementService.updateLegacySettlementReference(payment);
            } else {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Missing Mollie settlement payment',
                });
            }
        } else {
            // Probably a payment in a different system/platform
        }
    }
}
