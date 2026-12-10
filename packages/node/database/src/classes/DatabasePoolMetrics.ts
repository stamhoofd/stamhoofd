import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { PoolConnection } from 'mysql2/promise';

const roles = ['main', 'statistics', 'migration', 'other'] as const;
/** Stable label shared by pools with the same purpose, independent of database or tenant. */
export type PoolRole = (typeof roles)[number];

type Activity = { readonly since: number };
const pools = new Set<DatabasePoolMetrics>();
const observedRoles = new Set<PoolRole>();
let enabled = false;

/**
 * Tracks work still in progress for one driver pool. A checkout moves from pending
 * to checked out when the driver returns a connection. A transaction also counts
 * as checked out until cleanup, so these two counts must not be added together.
 */
export class DatabasePoolMetrics {
    private static readonly connectionRoles = new WeakMap<PoolConnection, PoolRole>();
    readonly role: PoolRole;
    private readonly pending = new Set<Activity>();
    private readonly checkedOut = new Set<Activity>();
    private readonly transactions = new Set<Activity>();

    constructor(
        role: PoolRole,
        readonly limit: number,
    ) {
        this.role = roles.includes(role) ? role : 'other';
        pools.add(this);
        observedRoles.add(this.role);
    }

    /** Remove this pool from role totals, including its configured connection limit. */
    close(): void {
        pools.delete(this);
    }

    /** Attribute a query to the pool that supplied its connection, even across instances. */
    static roleOf(connection: PoolConnection): PoolRole {
        return this.connectionRoles.get(connection) ?? 'other';
    }

    /**
     * Return an idempotent completion callback when metrics are enabled. Set insertion
     * order keeps the oldest unfinished operation first, even when work finishes out of order.
     */
    private start(activity: Set<Activity>): (() => void) | undefined {
        if (!enabled) return;
        const token = { since: performance.now() };
        activity.add(token);
        return () => {
            activity.delete(token);
        };
    }

    startPending(): (() => void) | undefined {
        return this.start(this.pending);
    }

    startCheckout(): (() => void) | undefined {
        return this.start(this.checkedOut);
    }

    /** A transaction holds one checkout, including while BEGIN and cleanup run. */
    startTransaction(connection: PoolConnection): (() => void) | undefined {
        if (!enabled) return;
        DatabasePoolMetrics.connectionRoles.set(connection, this.role);
        const token = { since: performance.now() };
        this.checkedOut.add(token);
        this.transactions.add(token);
        return () => {
            this.transactions.delete(token);
            this.checkedOut.delete(token);
        };
    }

    /**
     * Only public getConnection() checkouts escape the wrapper's try/finally.
     * Observe their cleanup without modifying mysql2's connection. Pool events
     * alone miss direct handoffs to a waiting caller.
     */
    callerLease(connection: PoolConnection): PoolConnection {
        const finish = this.startCheckout();
        if (!finish) return connection;
        const lease = new Proxy(connection, {
            get(target, key, receiver): unknown {
                if (key === 'release' || key === 'destroy') {
                    return () => {
                        try {
                            target[key]();
                        } finally {
                            finish();
                        }
                    };
                }
                if (key === 'end') {
                    return (...args: Parameters<PoolConnection['end']>) =>
                        target.end(...args).finally(finish);
                }
                return Reflect.get(target, key, receiver);
            },
        });
        DatabasePoolMetrics.connectionRoles.set(lease, this.role);
        return lease;
    }

    activity(key: 'pending' | 'checkedOut' | 'transactions'): ReadonlySet<Activity> {
        return this[key];
    }
}

onApplicationMeter((meter) => {
    enabled = !!meter;
    if (!meter) return;

    const limit = meter.createObservableGauge('stamhoofd.db.pool.connection_limit');
    const activities = [
        {
            key: 'pending',
            count: meter.createObservableGauge('stamhoofd.db.pool.pending'),
            age: meter.createObservableGauge('stamhoofd.db.pool.oldest_pending.milliseconds', {
                unit: 'ms',
            }),
        },
        {
            key: 'checkedOut',
            count: meter.createObservableGauge('stamhoofd.db.pool.checked_out'),
            age: meter.createObservableGauge('stamhoofd.db.pool.oldest_checked_out.milliseconds', {
                unit: 'ms',
            }),
        },
        {
            key: 'transactions',
            count: meter.createObservableGauge('stamhoofd.db.pool.transactions'),
            age: meter.createObservableGauge('stamhoofd.db.pool.oldest_transaction.milliseconds', {
                unit: 'ms',
            }),
        },
    ] as const;

    meter.addBatchObservableCallback(
        (result) => {
            const now = performance.now();
            // A previously observed role reports zero even after its last pool closes.
            for (const role of observedRoles) {
                const matching = [...pools].filter((pool) => pool.role === role);
                const attributes = { pool_role: role };
                const connectionLimit = matching.some((pool) => pool.limit === 0)
                    ? 0
                    : matching.reduce((sum, pool) => sum + pool.limit, 0);
                result.observe(limit, connectionLimit, attributes);

                for (const { key, count, age } of activities) {
                    let total = 0;
                    let oldestAge = 0;
                    for (const pool of matching) {
                        const active = pool.activity(key);
                        total += active.size;
                        const oldest = active.values().next().value;
                        if (oldest) oldestAge = Math.max(oldestAge, now - oldest.since);
                    }
                    result.observe(count, total, attributes);
                    result.observe(age, oldestAge, attributes);
                }
            }
        },
        [limit, ...activities.flatMap(({ count, age }) => [count, age])],
    );
});
