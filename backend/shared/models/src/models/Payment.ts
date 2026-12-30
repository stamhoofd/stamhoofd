import { column, Database, DatabaseInstance } from '@stamhoofd/node-database';
import {
    BalanceItemDetailed,
    BalanceItemPaymentDetailed,
    BaseOrganization,
    PaymentCustomer,
    PaymentGeneral,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    PaymentType,
    SettlementReference,
    TransferSettings,
} from '@stamhoofd/structures';
import { PaymentSettlementDetailed } from '@stamhoofd/structures/settlements/PaymentSettlement.js';
import { Settlement as SettlementStruct } from '@stamhoofd/structures/settlements/Settlement.js';
import type { PaymentSettlement as PaymentSettlementModel } from './PaymentSettlement.js';
import type { Settlement as SettlementModel } from './Settlement.js';
import { Formatter, STMath } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import { QueryableModel } from '@stamhoofd/node-sql';
import { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import type { BalanceItem } from './BalanceItem.js';
import type { BalanceItemPayment } from './BalanceItemPayment.js';
import { Organization } from './Organization.js';

export class Payment extends QueryableModel {
    static table = 'payments';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * Types of payment:
     * - Payment (default) = positive amount or zero
     * - Refund = negative amount
     * - Rebooking = zero payment due to rebooking
     */
    @column({ type: 'string' })
    type = PaymentType.Payment;

    /**
     * How the payment is paid out or refunded
     */
    @column({ type: 'string' })
    method: PaymentMethod;

    @column({ type: 'json', decoder: PaymentCustomer, nullable: true })
    customer: PaymentCustomer | null = null;

    @column({ type: 'string', nullable: true })
    provider: PaymentProvider | null = null;

    @column({ type: 'string' })
    status: PaymentStatus;

    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * payingUserId
     */
    @column({ type: 'string', nullable: true })
    payingUserId: string | null = null;

    /**
     * External ID of the mandate used for this payment
     */
    @column({ type: 'string', nullable: true })
    mandateId: string | null = null;

    /**
     * Link to related payment that was reversed.
     * Used for refunds and chargebacks
     */
    @column({ type: 'string', nullable: true })
    reversingPaymentId: string | null = null;

    /**
     * @deprecated
     */
    get userId() {
        return this.payingUserId;
    }

    /**
     * @deprecated
     */
    set userId(id: string | null) {
        this.payingUserId = id;
    }

    /**
     * If an organization paid, this contains the organization id
     */
    @column({ type: 'string', nullable: true })
    payingOrganizationId: string | null = null;

    @column({ type: 'string', nullable: true })
    stripeAccountId: string | null = null;

    /**
     * For automatic payment creation, reference is used to determine if it already is created or not.
     */
    @column({ type: 'string', nullable: true })
    reference: string | null = null;

    @column({ type: 'json', decoder: CreateMandateSettings, nullable: true })
    createMandate: CreateMandateSettings | null = null;

    /**
     * Total price
     */
    @column({ type: 'integer' })
    price: number;

    /**
     * Total price refunded or charged back
     */
    @column({ type: 'integer' })
    refundedAmount = 0;

    /**
     * Total price (negative, like refundedAmount) of refunds that are still pending at the
     * payment provider. Moves to refundedAmount once the provider confirms the refund.
     */
    @column({ type: 'integer' })
    pendingRefundAmount = 0;

    /**
     * The difference between the sum of the balance item payments price and the price of the payment, caused by rounding to 1 cent.
     * This cannot be >= 100 (= 0,01 euro) or <= -100 (=-0,01 euro)
     *
     * For understanding the sign of the value, regard it as an extra balance item to the payment.
     *
     * Just like all prices, this price is stored per ten thousand (1 = 0,0001 ). Storing smaller units is not possible because even in balance items, the price to pay cannot be smaller than 0,0001 euro
     *
     * E.g. total price to pay is 0,242 because of VAT, then we round this to 0,24. The roundingAmount will be -0,002 in this case, because all the items (0,242) - 0,002 = 0,24.
     */
    @column({ type: 'integer' })
    roundingAmount = 0;

    /**
     * Fee paid to the payment provider (if available, otherwise set to 0)
     * Note: only set when we substract it from the payouts and need to invoice it (if using Stripe Express)
     */
    @column({ type: 'integer' })
    transferFee = 0;

    /**
     * Service fee that will be substracted from the payout (in addition to the transfer fee)
     * Will get invoiced at the end of the month
     *
     * This INCLUDES VAT
     */
    @column({ type: 'integer' })
    serviceFeePayout = 0;

    /**
     * Service fee, not substracted from a payout, that needs to be paid via a different payment
     *
     * This EXCLUDES VAT
     */
    @column({ type: 'integer' })
    serviceFeeManual = 0;

    /**
     * Part of the serviceFeeManual, that has been invoiced (added to outstanding balance)
     */
    @column({ type: 'integer' })
    serviceFeeManualCharged = 0;

    /**
     * Transfer fee - if we need to charge this for a certain provider
     *
     * This EXCLUDES VAT
     */
    @column({ type: 'integer' })
    transferFeeManual = 0;

    /**
     * Part of the transferFeeManual, that has been invoiced (added to outstanding balance)
     */
    @column({ type: 'integer' })
    transferFeeManualCharged = 0;

    /**
     * Included in the total price
     */
    @column({ type: 'integer', nullable: true })
    freeContribution: number | null = null;

    @column({ type: 'string', nullable: true })
    transferDescription: string | null = null;

    @column({ type: 'json', nullable: true, decoder: TransferSettings })
    transferSettings: TransferSettings | null = null;

    @column({ type: 'string', nullable: true })
    invoiceId: string | null = null;

    /**
     * In case the payment was initiated by an admin or not.
     */
    @column({ type: 'string', nullable: true })
    adminUserId: string | null = null;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    _forceUpdatedAt: Date | null = null;

    @column({
        type: 'datetime',
        beforeSave() {
            if (this._forceUpdatedAt) {
                return this._forceUpdatedAt;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    @column({ type: 'datetime', nullable: true })
    paidAt: Date | null = null;

    /// Settlement meta data
    @column({ type: 'json', decoder: SettlementReference, nullable: true })
    settlement: SettlementReference | null = null;

    @column({ type: 'string', nullable: true })
    iban: string | null = null;

    @column({ type: 'string', nullable: true })
    ibanName: string | null = null;

    get canChangeStatus() {
        return (
            this.price !== 0 &&
            (this.method === PaymentMethod.Transfer ||
                this.method === PaymentMethod.PointOfSale ||
                this.method === PaymentMethod.Unknown)
        );
    }

    generateDescription(
        organization: Organization,
        reference: string,
        replacements: ReadonlyMap<string, string> = new Map(),
    ) {
        const settings = this.transferSettings ?? organization.meta.transferSettings;
        this.transferDescription = settings.generateDescription(
            reference,
            organization.address.country,
            replacements,
        );
    }

    /**
     * Counts the refunds of the payment into refundedAmount and pendingRefundAmount.
     *
     * Refunds of the same payment can change at the same time, also in other processes. The payment
     * is reloaded with a lock, and the refunds are read after getting it: the last update counts
     * every refund (reading them before the lock, an update could save an older count after a newer
     * one). Runs in a transaction of its own: a surrounding transaction could hold locks in the
     * opposite order, or have read the refunds before the lock.
     */
    static async updateRefundedAmount(paymentId: string) {
        const database = Database.instance;
        if (database.isInTransaction()) {
            throw new Error('Payment.updateRefundedAmount can not run inside another transaction');
        }

        for (let attempt = 1; ; attempt++) {
            try {
                await database.beginTransaction(async () => {
                    const [rows] = await database.select(
                        `SELECT * FROM \`${Payment.table}\` WHERE \`id\` = ? FOR UPDATE`,
                        [paymentId],
                    );
                    const payment = Payment.fromRow(rows[0]?.[Payment.table]);
                    if (!payment) {
                        return;
                    }

                    // The first plain read of the transaction, so it sees every refund saved before
                    // the lock, without locking the refunds
                    const reversals = await Payment.select()
                        .where('reversingPaymentId', paymentId)
                        .fetch();

                    payment.refundedAmount = reversals
                        .filter((p) => p.status === PaymentStatus.Succeeded)
                        .reduce((total, p) => total + p.price, 0);

                    payment.pendingRefundAmount = reversals
                        .filter(
                            (p) =>
                                p.status !== PaymentStatus.Succeeded &&
                                p.status !== PaymentStatus.Failed,
                        )
                        .reduce((total, p) => total + p.price, 0);

                    await payment.save();
                });
                return;
            } catch (error) {
                // MySQL rolled the transaction back right away, so it can run again. Not after a
                // lock wait timeout: that already waited a long time while holding a connection
                if (DatabaseInstance.isDeadlockError(error) && attempt < 3) {
                    continue;
                }
                throw error;
            }
        }
    }

    static roundPrice(price: number) {
        return STMath.round(price / 100) * 100;
    }

    static async getGeneralStructure(
        payments: Payment[],
        includeSettlements = false,
    ): Promise<PaymentGeneral[]> {
        if (payments.length === 0) {
            return [];
        }

        const { balanceItemPayments, balanceItems } = await Payment.loadBalanceItems(payments);
        const { payingOrganizations } = await Payment.loadPayingOrganizations(payments);
        const { paymentSettlements, settlements } = includeSettlements
            ? await Payment.loadSettlements(payments)
            : { paymentSettlements: [], settlements: [] };

        return this.getGeneralStructureFromRelations(
            {
                payments,
                balanceItemPayments,
                balanceItems,
                payingOrganizations,
                paymentSettlements,
                settlements,
            },
            includeSettlements,
        );
    }

    static getGeneralStructureFromRelations(
        {
            payments,
            balanceItemPayments,
            balanceItems,
            payingOrganizations,
            paymentSettlements,
            settlements,
        }: {
            payments: Payment[];
            balanceItemPayments: BalanceItemPayment[];
            balanceItems: BalanceItem[];
            payingOrganizations: Organization[];
            paymentSettlements?: PaymentSettlementModel[];
            settlements?: SettlementModel[];
        },
        includeSettlements = false,
    ): PaymentGeneral[] {
        if (payments.length === 0) {
            return [];
        }

        return payments.map((payment) => {
            const payingOrganization = payment.payingOrganizationId
                ? payingOrganizations.find((o) => o.id === payment.payingOrganizationId)
                : null;
            return PaymentGeneral.create({
                ...payment,
                payingOrganization: payingOrganization
                    ? BaseOrganization.create({
                          ...payingOrganization,
                      })
                    : null,
                balanceItemPayments: balanceItemPayments
                    .filter((item) => item.paymentId === payment.id)
                    .map((item) => {
                        const balanceItem = balanceItems.find((b) => b.id === item.balanceItemId);

                        return BalanceItemPaymentDetailed.create({
                            ...item,
                            balanceItem: BalanceItemDetailed.create({
                                ...balanceItem,
                            }),
                        });
                    }),
                ...(payment.provider !== PaymentProvider.Stripe ? { stripeAccountId: null } : {}),
                ...(includeSettlements
                    ? {
                          settlements: (paymentSettlements ?? [])
                              .filter((line) => {
                                  if (line.paymentId !== payment.id) {
                                      return false;
                                  }
                                  // A payment is only settled by the payouts of its own organization
                                  const settlement = (settlements ?? []).find(
                                      (s) => s.id === line.settlementId,
                                  );
                                  return (
                                      settlement !== undefined &&
                                      settlement.organizationId === payment.organizationId
                                  );
                              })
                              .map((line) => {
                                  const settlement = (settlements ?? []).find(
                                      (s) => s.id === line.settlementId,
                                  );
                                  return PaymentSettlementDetailed.create({
                                      ...line,
                                      settlement: SettlementStruct.create({ ...settlement }),
                                  });
                              }),
                      }
                    : {
                          settlement: null,
                          settlements: [],
                          transferFee: 0,
                          stripeAccountId: null,
                          serviceFeeManual: 0,
                          serviceFeeManualCharged: 0,
                          transferFeeManual: 0,
                          transferFeeManualCharged: 0,
                          serviceFeePayout: 0,
                      }),
            });
        });
    }

    /**
     *
     * @param checkPermissions Only set to undefined when not returned in the API + not for public use
     * @returns
     */
    async getGeneralStructure(): Promise<PaymentGeneral> {
        return (await Payment.getGeneralStructure([this], false))[0];
    }

    static async loadBalanceItems(payments: Payment[]) {
        if (payments.length === 0) {
            return { balanceItemPayments: [], balanceItems: [] };
        }
        const { BalanceItemPayment } = await import('./BalanceItemPayment.js');
        const { BalanceItem } = await import('./BalanceItem.js');

        // Load all the related models from the database so we can build the structures
        const balanceItemPayments = await BalanceItemPayment.where({
            paymentId: {
                sign: 'IN',
                value: payments.map((p) => p.id),
            },
        });
        const ids = Formatter.uniqueArray(balanceItemPayments.map((p) => p.balanceItemId));
        const balanceItems = await BalanceItem.getByIDs(...ids);

        return { balanceItemPayments, balanceItems };
    }

    /**
     * Mirrors loadBalanceItems for the settlements a payment was part of. Only payouts of the
     * payments' own organizations: a payment is never settled by another organization's payout.
     */
    static async loadSettlements(payments: Payment[]) {
        if (payments.length === 0) {
            return { paymentSettlements: [], settlements: [] };
        }
        const { PaymentSettlement } = await import('./PaymentSettlement.js');
        const { Settlement } = await import('./Settlement.js');

        const paymentSettlements = await PaymentSettlement.select()
            .where(
                'paymentId',
                payments.map((p) => p.id),
            )
            .fetch();

        const ids = Formatter.uniqueArray(paymentSettlements.map((line) => line.settlementId));
        const organizationIds = Formatter.uniqueArray(payments.map((p) => p.organizationId));
        const settlements =
            ids.length > 0
                ? await Settlement.select()
                      .where('id', ids)
                      .where('organizationId', organizationIds)
                      .fetch()
                : [];

        return { paymentSettlements, settlements };
    }

    static async loadPayingOrganizations(payments: Payment[]) {
        const ids = Formatter.uniqueArray(
            payments.map((p) => p.payingOrganizationId).filter((p) => p !== null),
        );
        if (ids.length === 0) {
            return { payingOrganizations: [] };
        }

        const payingOrganizations = await Organization.getByIDs(...ids);

        return { payingOrganizations };
    }

    static async loadBalanceItemRelations(balanceItems: BalanceItem[]) {
        const { Order } = await import('./Order.js');
        const { Member } = await import('./Member.js');

        // Load members and orders
        const registrationIds = Formatter.uniqueArray(
            balanceItems.flatMap((b) => (b.registrationId ? [b.registrationId] : [])),
        );
        const orderIds = Formatter.uniqueArray(
            balanceItems.flatMap((b) => (b.orderId ? [b.orderId] : [])),
        );

        const registrations = await Member.getRegistrationWithMembersByIDs(registrationIds);
        const orders = await Order.getByIDs(...orderIds);

        return { registrations, orders };
    }
}
