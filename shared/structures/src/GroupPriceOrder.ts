const sortKeyPrefix = 'groupPriceOrder:';

/**
 * Sorts registrations of one group in the order of the prices in the settings of that group.
 * Prices that are no longer in the settings come last, ordered by id.
 *
 * The ids are part of the sort key. All pages of a list, selection or export therefore use the same order,
 * also when somebody changes the settings in the meantime.
 */
export class GroupPriceOrder {
    readonly priceIds: string[];

    constructor(priceIds: string[]) {
        this.priceIds = priceIds.map((id) => id.toLowerCase());
    }

    static fromSortKey(key: string): GroupPriceOrder | null {
        return key.startsWith(sortKeyPrefix)
            ? new GroupPriceOrder(key.slice(sortKeyPrefix.length).split(';'))
            : null;
    }

    get sortKey(): string {
        return sortKeyPrefix + this.priceIds.join(';');
    }

    /** Has to stay equal to the SQL expression of this order in the API. */
    getSortValue(priceId: string): string {
        const id = priceId.toLowerCase();
        const index = this.priceIds.indexOf(id);
        return (index === -1 ? 9999 : 1001 + index) + id;
    }

    compare(a: string, b: string): number {
        const valueA = this.getSortValue(a);
        const valueB = this.getSortValue(b);
        return valueA < valueB ? -1 : valueA > valueB ? 1 : 0;
    }
}
