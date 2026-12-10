import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { PoolConnection } from 'mysql2/promise';

const roles = ['main', 'statistics', 'migration', 'other'] as const;
export type PoolRole = (typeof roles)[number];

type Activity = { since: number };
const pools = new Set<DatabasePoolMetrics>();
const observedRoles = new Set<PoolRole>();
let enabled = false;

export class DatabasePoolMetrics {
    private static readonly connectionRoles = new WeakMap<PoolConnection, PoolRole>();
    readonly role: PoolRole;
    readonly pending = new Set<Activity>();
    readonly checkedOut = new Set<Activity>();
    readonly transactions = new Set<Activity>();

    constructor(role: PoolRole, readonly limit: number) {
        this.role = roles.includes(role) ? role : 'other';
        pools.add(this);
        observedRoles.add(this.role);
    }

    close() {
        pools.delete(this);
    }

    static roleOf(connection: PoolConnection): PoolRole {
        return this.connectionRoles.get(connection) ?? 'other';
    }

    start(activity: Set<Activity>): (() => void) | undefined {
        if (!enabled) return;
        const token = { since: performance.now() };
        activity.add(token);
        return () => {
            activity.delete(token);
        };
    }

    trackConnection(connection: PoolConnection) {
        const finish = this.start(this.checkedOut);
        if (!finish) return;
        DatabasePoolMetrics.connectionRoles.set(connection, this.role);

        // mysql2 returns a fresh promise connection for each checkout and skips the pool
        // acquire/release events when it hands a connection straight to a queued caller.
        const { release, destroy, end } = connection;
        connection.release = () => {
            try {
                release.call(connection);
            } finally {
                finish();
            }
        };
        connection.destroy = () => {
            try {
                destroy.call(connection);
            } finally {
                finish();
            }
        };
        connection.end = async (options) => {
            try {
                await end.call(connection, options);
            } finally {
                finish();
            }
        };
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
            // Emit zero after the last pool of a role closes: the exporter can retain old samples.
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
                        const active = pool[key];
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
