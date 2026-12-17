import {
    BalanceItem,
    BalanceItemPayment,
    Invoice,
    InvoicedBalanceItem,
    Payment,
} from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';

/**
 * One payment, balance item or invoice, with what decides its term.
 */
export type PaymentGroupPart = {
    id: string;
    /**
     * The organization the part belongs to (the seller). Null for payments of the platform.
     */
    organizationId: string | null;
    /**
     * The organization that pays, e.g. an organization paying its memberships to the platform.
     */
    payingOrganizationId: string | null;
    /**
     * Every date of the part: the term of the group starts at the latest date of all its parts.
     */
    dates: Date[];
};

export type PaymentGroupFacts = {
    balanceItems: PaymentGroupPart[];
    payments: PaymentGroupPart[];
    invoices: PaymentGroupPart[];
    /**
     * A balance item bills an application fee of Stamhoofd: those always stay (and can't be deleted, ON DELETE RESTRICT).
     */
    billsApplicationFee: boolean;
};

export type LoadedPaymentGroup = PaymentGroupFacts & {
    /**
     * A part was not expanded (e.g. not due by itself), so the group is not complete: it is never planned.
     */
    blocked: boolean;
    /**
     * Loading stopped at MAX_PAYMENT_GROUP_SIZE before the group was complete.
     */
    tooLarge: boolean;
};

type NodeKey = `b:${string}` | `p:${string}` | `i:${string}`;

const QUERY_CHUNK_SIZE = 500;

/**
 * Groups beyond this many parts are not loaded completely, and never planned. The planner counts them in the
 * statistics of the plan (KeptTooLarge), so we can look at them.
 */
export const MAX_PAYMENT_GROUP_SIZE = 2000;

function chunks<T>(list: T[]): T[][] {
    const result: T[][] = [];
    for (let i = 0; i < list.length; i += QUERY_CHUNK_SIZE) {
        result.push(list.slice(i, i + QUERY_CHUNK_SIZE));
    }
    return result;
}

function compact(dates: (Date | null)[]): Date[] {
    return dates.filter((date): date is Date => date !== null);
}

/**
 * Loads the groups of payments, balance items and invoices that are linked to each other, through
 * balance_item_payments, invoiced_balance_items and payments.invoiceId.
 */
export class DataRetentionPaymentGroupLoader {
    /**
     * MAX_PAYMENT_GROUP_SIZE, lowered in tests.
     */
    static maxSize = MAX_PAYMENT_GROUP_SIZE;

    private readonly parts = new Map<NodeKey, PaymentGroupPart>();
    private readonly parent = new Map<NodeKey, NodeKey>();
    /**
     * The number of parts found so far of each group, by its root.
     */
    private readonly sizes = new Map<NodeKey, number>();
    private readonly queued = new Set<NodeKey>();
    private readonly blocked = new Set<NodeKey>();
    private readonly tooLarge = new Set<NodeKey>();
    private readonly feeBalanceItemIds = new Set<string>();

    private pending: { b: Set<string>; p: Set<string>; i: Set<string> } = {
        b: new Set(),
        p: new Set(),
        i: new Set(),
    };

    /**
     * @param expand whether to follow the links of a part. A part that is not expanded blocks its group, e.g. a
     * part that is not due by itself: then the whole group can't be due either, and loading the rest is not needed.
     */
    constructor(
        private readonly expand: (kind: 'b' | 'p' | 'i', part: PaymentGroupPart) => boolean = () =>
            true,
    ) {}

    static async load(
        seeds: { balanceItemIds?: string[]; paymentIds?: string[]; invoiceIds?: string[] },
        expand?: (kind: 'b' | 'p' | 'i', part: PaymentGroupPart) => boolean,
    ): Promise<LoadedPaymentGroup[]> {
        const loader = new DataRetentionPaymentGroupLoader(expand);
        for (const id of seeds.balanceItemIds ?? []) {
            loader.queue(`b:${id}`);
        }
        for (const id of seeds.paymentIds ?? []) {
            loader.queue(`p:${id}`);
        }
        for (const id of seeds.invoiceIds ?? []) {
            loader.queue(`i:${id}`);
        }
        await loader.run();
        return loader.getGroups();
    }

    private queue(key: NodeKey) {
        if (this.queued.has(key)) {
            return;
        }
        this.queued.add(key);
        this.parent.set(key, key);
        this.sizes.set(key, 1);
        const kind = key[0] as 'b' | 'p' | 'i';
        this.pending[kind].add(key.substring(2));
    }

    private find(key: NodeKey): NodeKey {
        let root = key;
        while (this.parent.get(root) !== root) {
            root = this.parent.get(root)!;
        }
        let current = key;
        while (current !== root) {
            const next = this.parent.get(current)!;
            this.parent.set(current, root);
            current = next;
        }
        return root;
    }

    private link(a: NodeKey, b: NodeKey) {
        this.queue(a);
        this.queue(b);
        const rootA = this.find(a);
        const rootB = this.find(b);
        if (rootA !== rootB) {
            this.parent.set(rootA, rootB);
            this.sizes.set(rootB, this.sizes.get(rootA)! + this.sizes.get(rootB)!);
            this.sizes.delete(rootA);
        }
    }

    private async run() {
        while (this.pending.b.size > 0 || this.pending.p.size > 0 || this.pending.i.size > 0) {
            const pending = this.pending;
            this.pending = { b: new Set(), p: new Set(), i: new Set() };

            // The queued parts of a group that has more parts than the limit are not loaded: it stays incomplete
            for (const kind of ['b', 'p', 'i'] as const) {
                for (const id of pending[kind]) {
                    const key: NodeKey = `${kind}:${id}`;
                    if (this.sizes.get(this.find(key))! > DataRetentionPaymentGroupLoader.maxSize) {
                        pending[kind].delete(id);
                        this.blocked.add(key);
                        this.tooLarge.add(key);
                    }
                }
            }

            const balanceItemIds = await this.loadBalanceItems([...pending.b]);
            const paymentIds = await this.loadPayments([...pending.p]);
            const invoiceIds = await this.loadInvoices([...pending.i]);

            await this.expandBalanceItems(balanceItemIds);
            await this.expandPayments(paymentIds);
            await this.expandInvoices(invoiceIds);
        }
    }

    /**
     * Stores the parts and returns the ids to expand.
     */
    private add(kind: 'b' | 'p' | 'i', part: PaymentGroupPart): string | null {
        const key: NodeKey = `${kind}:${part.id}`;
        this.parts.set(key, part);
        if (!this.expand(kind, part)) {
            this.blocked.add(key);
            return null;
        }
        return part.id;
    }

    private async loadBalanceItems(ids: string[]): Promise<string[]> {
        const expand: string[] = [];
        for (const chunk of chunks(ids)) {
            const rows = await BalanceItem.select(
                'id',
                'organizationId',
                'payingOrganizationId',
                'createdAt',
                'dueAt',
            )
                .where('id', chunk)
                .fetch();
            for (const row of rows) {
                const id = this.add('b', {
                    id: row.id,
                    organizationId: row.organizationId,
                    payingOrganizationId: row.payingOrganizationId,
                    dates: compact([row.createdAt, row.dueAt]),
                });
                if (id) {
                    expand.push(id);
                }
            }
            const fees = await ApplicationFee.select('id', 'balanceItemId')
                .where('balanceItemId', chunk)
                .fetch();
            for (const fee of fees) {
                if (fee.balanceItemId) {
                    this.feeBalanceItemIds.add(fee.balanceItemId);
                }
            }
        }
        return expand;
    }

    private async loadPayments(ids: string[]): Promise<string[]> {
        const expand: string[] = [];
        for (const chunk of chunks(ids)) {
            const rows = await Payment.select(
                'id',
                'organizationId',
                'payingOrganizationId',
                'invoiceId',
                'createdAt',
                'paidAt',
            )
                .where('id', chunk)
                .fetch();
            for (const row of rows) {
                const id = this.add('p', {
                    id: row.id,
                    organizationId: row.organizationId,
                    payingOrganizationId: row.payingOrganizationId,
                    dates: compact([row.createdAt, row.paidAt]),
                });
                if (id && row.invoiceId) {
                    this.link(`p:${row.id}`, `i:${row.invoiceId}`);
                }
                if (id) {
                    expand.push(id);
                }
            }
        }
        return expand;
    }

    private async loadInvoices(ids: string[]): Promise<string[]> {
        const expand: string[] = [];
        for (const chunk of chunks(ids)) {
            const rows = await Invoice.select(
                'id',
                'organizationId',
                'payingOrganizationId',
                'createdAt',
                'invoicedAt',
            )
                .where('id', chunk)
                .fetch();
            for (const row of rows) {
                const id = this.add('i', {
                    id: row.id,
                    organizationId: row.organizationId,
                    payingOrganizationId: row.payingOrganizationId,
                    dates: compact([row.createdAt, row.invoicedAt]),
                });
                if (id) {
                    expand.push(id);
                }
            }
        }
        return expand;
    }

    private async expandBalanceItems(ids: string[]) {
        for (const chunk of chunks(ids)) {
            const links = await BalanceItemPayment.select('id', 'balanceItemId', 'paymentId')
                .where('balanceItemId', chunk)
                .fetch();
            for (const link of links) {
                this.link(`b:${link.balanceItemId}`, `p:${link.paymentId}`);
            }
            const invoiced = await InvoicedBalanceItem.select('id', 'balanceItemId', 'invoiceId')
                .where('balanceItemId', chunk)
                .fetch();
            for (const line of invoiced) {
                this.link(`b:${line.balanceItemId}`, `i:${line.invoiceId}`);
            }
        }
    }

    private async expandPayments(ids: string[]) {
        for (const chunk of chunks(ids)) {
            const links = await BalanceItemPayment.select('id', 'balanceItemId', 'paymentId')
                .where('paymentId', chunk)
                .fetch();
            for (const link of links) {
                this.link(`p:${link.paymentId}`, `b:${link.balanceItemId}`);
            }
        }
    }

    private async expandInvoices(ids: string[]) {
        for (const chunk of chunks(ids)) {
            const invoiced = await InvoicedBalanceItem.select('id', 'balanceItemId', 'invoiceId')
                .where('invoiceId', chunk)
                .fetch();
            for (const line of invoiced) {
                this.link(`i:${line.invoiceId}`, `b:${line.balanceItemId}`);
            }
            const payments = await Payment.select('id', 'invoiceId')
                .where('invoiceId', chunk)
                .fetch();
            for (const payment of payments) {
                this.link(`i:${payment.invoiceId!}`, `p:${payment.id}`);
            }
        }
    }

    private getGroups(): LoadedPaymentGroup[] {
        const groups = new Map<NodeKey, LoadedPaymentGroup>();
        const getGroup = (key: NodeKey) => {
            const root = this.find(key);
            let group = groups.get(root);
            if (!group) {
                group = {
                    balanceItems: [],
                    payments: [],
                    invoices: [],
                    billsApplicationFee: false,
                    blocked: false,
                    tooLarge: false,
                };
                groups.set(root, group);
            }
            return group;
        };

        for (const key of this.queued) {
            const group = getGroup(key);
            if (this.blocked.has(key)) {
                group.blocked = true;
            }
            if (this.tooLarge.has(key)) {
                group.tooLarge = true;
            }
            const part = this.parts.get(key);
            if (!part) {
                // Gone, or not loaded because the group is too large
                continue;
            }
            switch (key[0]) {
                case 'b':
                    group.balanceItems.push(part);
                    if (this.feeBalanceItemIds.has(part.id)) {
                        group.billsApplicationFee = true;
                    }
                    break;
                case 'p':
                    group.payments.push(part);
                    break;
                case 'i':
                    group.invoices.push(part);
                    break;
            }
        }
        return [...groups.values()].filter(
            (group) =>
                group.balanceItems.length > 0 ||
                group.payments.length > 0 ||
                group.invoices.length > 0,
        );
    }
}
