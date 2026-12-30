import type { Occupancy } from './statisticsStock';

/** One row of a ranked list. */
export type StatisticsRow = {
    id: string;
    name: string;
    description?: string;
    occupancy?: Occupancy;
    thumbnail?: { src?: string; fit?: 'contain'; icon?: string; iconSize?: 'large'; variant?: 'gray' | 'white' | 'error' };
    /** The number of articles, orders or tickets. */
    amount: number;
    /** What the amount is made of, such as the options that were chosen. */
    parts?: StatisticsRow[];
    price?: number;
    /** Out of how many, such as the tickets that were sold. */
    maximum?: number | null;
    children?: StatisticsRow[];
    /** Whether the children are the prices of an article. */
    hasPrices?: boolean;
    /** A price with its own stock, of which nothing is left. */
    soldOut?: boolean;
};

export function group<T>(values: T[], getRow: (value: T) => StatisticsRow | null): StatisticsRow[] {
    const rows = new Map<string, StatisticsRow>();
    for (const value of values) {
        const row = getRow(value);
        if (!row) {
            continue;
        }
        const existing = rows.get(row.id);
        if (!existing) {
            rows.set(row.id, row);
            continue;
        }
        existing.amount += row.amount;
        existing.price = existing.price === undefined ? undefined : existing.price + (row.price ?? 0);
        existing.maximum = (existing.maximum ?? 0) + (row.maximum ?? 0);
    }
    return [...rows.values()].sort((a, b) => b.amount - a.amount);
}

export function groupBy<T>(values: T[], getKey: (value: T) => string | undefined) {
    const groups = new Map<string | undefined, T[]>();
    for (const value of values) {
        const key = getKey(value);
        const group = groups.get(key);
        if (group) {
            group.push(value);
        } else {
            groups.set(key, [value]);
        }
    }
    return groups;
}
