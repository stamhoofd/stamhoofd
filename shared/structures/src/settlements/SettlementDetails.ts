import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';

import { PaymentGeneral } from '../members/PaymentGeneral.js';
import { PaymentMethod } from '../PaymentMethod.js';
import { PaymentType } from '../PaymentType.js';
import { ApplicationFeeType } from './ApplicationFeeType.js';
import { Settlement } from './Settlement.js';
import { SettlementChargeType } from './SettlementChargeType.js';

/**
 * The payments of a payout that have the same method and type, added together. A payout can hold
 * thousands of payments, so they are never sent one by one.
 */
export class SettlementPaymentGroup extends AutoEncoder {
    @field({ decoder: new EnumDecoder(PaymentMethod) })
    method: PaymentMethod;

    @field({ decoder: new EnumDecoder(PaymentType) })
    type: PaymentType;

    /**
     * Signed effect of these payments on the payout amount.
     */
    @field({ decoder: IntegerDecoder })
    amount = 0;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

/**
 * The charges of a payout that have the same type, payment method and invoice, added together.
 */
export class SettlementChargeGroup extends AutoEncoder {
    @field({ decoder: new EnumDecoder(SettlementChargeType) })
    type: SettlementChargeType;

    /**
     * Method of the payment the charge was made for. Null for charges without a payment.
     */
    @field({ decoder: new EnumDecoder(PaymentMethod), nullable: true })
    method: PaymentMethod | null = null;

    /**
     * Which invoice bills these charges, see getSettlementInvoiceName. Null when no invoice does, or
     * when we don't know it (yet).
     */
    @field({ decoder: StringDecoder, nullable: true })
    providerInvoiceId: string | null = null;

    /**
     * Signed effect of these charges on the payout amount: negative for a cost.
     */
    @field({ decoder: IntegerDecoder })
    amount = 0;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

export enum SettlementApplicationFeeState {
    Invoiced = 'Invoiced',

    /**
     * Not invoiced yet: the next monthly invoice bills it.
     */
    Pending = 'Pending',

    /**
     * Not invoiced yet, and the organization or account that paid it no longer exists: the invoicer
     * waits longer before it bills the fee, without a payer.
     */
    Uncollectible = 'Uncollectible',
}

/**
 * The application fees in a platform payout with the same type and state, added together.
 */
export class SettlementApplicationFeeGroup extends AutoEncoder {
    @field({ decoder: new EnumDecoder(ApplicationFeeType) })
    type: ApplicationFeeType;

    @field({ decoder: new EnumDecoder(SettlementApplicationFeeState) })
    state: SettlementApplicationFeeState;

    @field({ decoder: IntegerDecoder })
    amount = 0;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

/**
 * Selects the application fees of a payout in one state. Without a paying organization or account a
 * fee is not billed to anyone (see SettlementService.refreshTotals).
 */
export function getApplicationFeeStateFilter(
    state: SettlementApplicationFeeState,
): StamhoofdFilter {
    switch (state) {
        case SettlementApplicationFeeState.Invoiced:
            return { balanceItemId: { $neq: null } };
        case SettlementApplicationFeeState.Pending:
            return {
                $and: [
                    { balanceItemId: null },
                    { payingOrganizationId: { $neq: null } },
                    { payingStripeAccountId: { $neq: null } },
                ],
            };
        case SettlementApplicationFeeState.Uncollectible:
            return {
                $and: [
                    { balanceItemId: null },
                    { $or: [{ payingOrganizationId: null }, { payingStripeAccountId: null }] },
                ],
            };
    }
}

/**
 * Where the entries of a payout are stored.
 */
export enum SettlementEntrySource {
    Payments = 'payments',
    Charges = 'charges',
    ApplicationFees = 'application-fees',
}

/**
 * One payment, charge or application fee in a payout.
 */
export class SettlementEntry extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    /**
     * Signed effect on the payout amount.
     */
    @field({ decoder: IntegerDecoder })
    amount = 0;

    @field({ decoder: DateDecoder })
    occurredAt: Date;

    /**
     * What the provider called a charge. Often empty.
     */
    @field({ decoder: StringDecoder })
    description = '';

    /**
     * The payment that was paid out or charged. For an application fee this is a payment of the
     * organization that paid the fee, which only platform admins receive. Null for a charge without
     * a payment.
     */
    @field({ decoder: PaymentGeneral, nullable: true })
    payment: PaymentGeneral | null = null;

    /**
     * The organization that paid an application fee.
     */
    @field({ decoder: StringDecoder, nullable: true })
    payingOrganizationName: string | null = null;
}

/**
 * A payout with everything that is in it.
 */
export class SettlementDetails extends Settlement {
    @field({ decoder: new ArrayDecoder(SettlementPaymentGroup) })
    payments: SettlementPaymentGroup[] = [];

    @field({ decoder: new ArrayDecoder(SettlementChargeGroup) })
    charges: SettlementChargeGroup[] = [];

    @field({ decoder: new ArrayDecoder(SettlementApplicationFeeGroup) })
    applicationFees: SettlementApplicationFeeGroup[] = [];
}
