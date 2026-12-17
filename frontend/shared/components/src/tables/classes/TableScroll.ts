export type TableScrollItem = {
    /** Unique across rows, headings and placeholders. */
    id: string;
    estimatedHeight: number;
};

type Changes = {
    items?: readonly TableScrollItem[];
    viewportHeight?: number;
    /** Pass null to invalidate a measurement and use the current estimate. */
    measurements?: ReadonlyMap<string, number | null>;
};

type PositionedItem = TableScrollItem & {
    index: number;
    top: number;
    height: number;
    measured: boolean;
};

function checkHeight(height: number, minimum = Number.MIN_VALUE) {
    if (!Number.isFinite(height) || height < minimum) {
        throw new RangeError('Invalid height');
    }
}

/**
 * Coordinates are CSS pixels from the start of the list. Layout changes rebuild
 * cumulative positions. Scrolling only searches for the first intersecting item
 * and enumerates the visible window.
 */
export class TableScroll {
    private items: PositionedItem[] = [];
    private byId = new Map<string, PositionedItem>();
    private viewportHeight = 0;
    private offset = 0;

    constructor(items: readonly TableScrollItem[], viewportHeight: number) {
        this.update({ items, viewportHeight });
    }

    get scrollTop() {
        return this.offset;
    }

    get totalHeight() {
        const last = this.items.at(-1);
        return last ? last.top + last.height : 0;
    }

    private clamp(top: number) {
        return Math.max(0, Math.min(top, this.totalHeight - this.viewportHeight));
    }

    private firstIndex(top: number) {
        let start = 0;
        let end = this.items.length;
        while (start < end) {
            const middle = Math.floor((start + end) / 2);
            const item = this.items[middle];
            if (item.top + item.height <= top) {
                start = middle + 1;
            } else {
                end = middle;
            }
        }
        return start;
    }

    get visible(): Readonly<PositionedItem>[] {
        const result: PositionedItem[] = [];
        if (this.viewportHeight > 0) {
            for (let i = this.firstIndex(this.offset); i < this.items.length && this.items[i].top < this.offset + this.viewportHeight; i++) {
                result.push(this.items[i]);
            }
        }
        return result;
    }

    /** Apply an independent layout change anchored to the current first row. */
    update(changes: Changes) {
        this.beginFrame()(changes);
    }

    /**
     * Start a user scroll or layout pass. Read visible immediately to measure
     * newly exposed items. Apply all changes in this pass through the returned
     * function, together or incrementally, before starting the next pass.
     *
     * Scrolling up keeps the previous first row as long as it still intersects
     * the viewport, so correcting estimates above it doesn't add to the scroll.
     * A jump uses the destination row. At zero we respect the start boundary.
     */
    beginFrame(scrollTop = this.offset) {
        if (!Number.isFinite(scrollTop)) {
            throw new RangeError('Invalid scroll position');
        }
        const previous = this.items[this.firstIndex(this.offset)];
        const target = this.clamp(scrollTop);
        const anchor = target > 0 && target < this.offset && previous && previous.top < target + this.viewportHeight
            ? previous
            : this.items[this.firstIndex(target)];
        this.offset = target;
        const initial = this.byId;
        let pending = new Map<string, number | null>();

        return ({ items, viewportHeight = this.viewportHeight, measurements }: Changes) => {
            checkHeight(viewportHeight, 0);
            if (items || measurements?.size) {
                const next = new Map(pending);
                for (const [id, height] of measurements ?? []) {
                    if (height !== null) {
                        checkHeight(height);
                    }
                    next.set(id, height);
                }
                this.layout(items ?? this.items, initial, next);
                pending = next;
            }
            this.viewportHeight = viewportHeight;
            const current = anchor && this.byId.get(anchor.id);
            this.offset = this.clamp(current ? current.top + (target - anchor.top) : target);
        };
    }

    private layout(items: readonly TableScrollItem[], initial: ReadonlyMap<string, PositionedItem>, measurements: ReadonlyMap<string, number | null>) {
        const byId = new Map<string, PositionedItem>();
        let top = 0;
        this.items = items.map(({ id, estimatedHeight }, index) => {
            checkHeight(estimatedHeight);
            if (byId.has(id)) {
                throw new Error('Duplicate scroll item id');
            }
            const previous = initial.get(id);
            const measurement = measurements.has(id) ? measurements.get(id) : previous?.measured ? previous.height : null;
            const height = measurement ?? estimatedHeight;
            const item = { id, estimatedHeight, index, top, height, measured: measurement != null };
            byId.set(id, item);
            top += height;
            return item;
        });
        this.byId = byId;
    }
}
