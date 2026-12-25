import { describe, expect, test } from 'vitest';
import { TableScroll } from './TableScroll';

function rows(count = 10, estimatedHeight = 40) {
    return Array.from({ length: count }, (_, index) => ({ id: String(index), estimatedHeight }));
}

function setup() {
    const scroll = new TableScroll(rows(), 120);
    scroll.beginFrame(120);
    return scroll;
}

function positions(scroll: TableScroll) {
    return scroll.visible.map(item => [item.id, item.top - scroll.scrollTop]);
}

describe('TableScroll', () => {
    test('retains a measurement received before its heading in the same frame', () => {
        const scroll = setup();
        const apply = scroll.beginFrame();
        apply({ measurements: new Map([['heading', 45]]) });
        apply({ items: [{ id: 'heading', estimatedHeight: 30 }, ...rows()] });
        expect(scroll.scrollTop).toBe(165);
        expect(positions(scroll)[0]).toEqual(['3', 0]);
    });

    test('rejects invalid input without corrupting layout', () => {
        const scroll = setup();
        const before = positions(scroll);
        expect(() => scroll.update({ items: [...rows(), ...rows()] })).toThrow();
        expect(() => scroll.update({ items: rows(1, 0) })).toThrow();
        expect(() => scroll.update({ measurements: new Map([['3', -1]]) })).toThrow();
        expect(() => scroll.update({ viewportHeight: NaN })).toThrow();
        expect(() => scroll.beginFrame(Infinity)).toThrow();
        expect(scroll.totalHeight).toBe(400);
        expect(positions(scroll)).toEqual(before);
    });

    test('compensates growth and shrinkage above the viewport', () => {
        const scroll = setup();
        const before = positions(scroll);
        for (const height of [76, 15]) {
            scroll.update({ measurements: new Map([['1', height]]) });
            expect(scroll.scrollTop).toBe(80 + height);
            expect(positions(scroll)).toEqual(before);
        }
    });

    test('scrolls up 30px even when the returning row measures 64px', () => {
        const scroll = setup();
        const apply = scroll.beginFrame(90);
        expect(scroll.visible[0]).toMatchObject({ id: '2', measured: false });
        apply({ measurements: new Map([['2', 64]]) });
        expect(positions(scroll)).toEqual([['2', -34], ['3', 30], ['4', 70], ['5', 110]]);
    });

    test('reflows the entire list around a partially visible row on resize', () => {
        const scroll = setup();
        scroll.beginFrame(126.5);
        for (const height of [55.5, 35]) {
            scroll.update({ items: rows(10, height), viewportHeight: 65 });
            expect(positions(scroll)[0]).toEqual(['3', -6.5]);
        }
    });

    test('moves only following rows when a visible row grows', () => {
        const scroll = setup();
        scroll.update({ measurements: new Map([['4', 70], ['8', 10]]) });
        expect(positions(scroll)).toEqual([['3', 0], ['4', 40], ['5', 110]]);
    });

    test('combines all four cases, even across a temporary end clamp', () => {
        const together = setup();
        const separate = setup();
        const items = rows(10, 48);
        const measurements = new Map([['1', 76], ['2', 64], ['4', 70]]);
        together.beginFrame(90)({ viewportHeight: 380, items, measurements });
        const apply = separate.beginFrame(90);
        apply({ viewportHeight: 380 });
        apply({ items });
        for (const pair of measurements) {
            apply({ measurements: new Map([pair]) });
        }
        expect(positions(together)[1]).toEqual(['3', 30]);
        expect(separate.scrollTop).toBe(together.scrollTop);
        expect(separate.visible).toEqual(together.visible);
    });

    test('keeps a measured heading anchored by id through a reload and invalidation', () => {
        const scroll = setup();
        const heading = { id: 'heading', estimatedHeight: 30 };
        scroll.update({ items: [heading, ...rows()] });
        expect(positions(scroll)[0]).toEqual(['3', 0]);
        scroll.beginFrame(5);
        scroll.update({ measurements: new Map([['heading', 45]]) });
        scroll.update({ items: [...rows(3), heading, ...rows().slice(3)] });
        expect(positions(scroll)[0]).toEqual(['heading', -5]);
        expect(scroll.visible[0].height).toBe(45);
        scroll.update({ measurements: new Map([['heading', null]]) });
        expect(scroll.visible[0].height).toBe(30);
    });

    test('reserves only the space needed by an explicit last heading and releases it on scroll or expansion', () => {
        const scroll = setup();
        const collapse = scroll.beginFrame(scroll.scrollTop, '4');
        collapse({ items: rows(5) });
        expect(positions(scroll).at(-1)).toEqual(['4', 40]);
        expect(scroll.totalHeight).toBe(240);
        collapse({ measurements: new Map([['4', 30]]) });
        expect(scroll.totalHeight).toBe(240);
        const scrollUp = scroll.beginFrame(100);
        scrollUp({ measurements: new Map([['2', 40]]) });
        expect(scroll.scrollTop).toBe(100);
        expect(scroll.totalHeight).toBe(220);
        scroll.beginFrame(50);
        expect(scroll.totalHeight).toBe(190);

        scroll.beginFrame(50, '4')({ items: rows() });
        expect(scroll.totalHeight).toBe(390);
        scroll.beginFrame(120, '4')({ items: rows(5) });
        expect(scroll.totalHeight).toBe(240);
        scroll.beginFrame(scroll.scrollTop, '4')({ items: rows() });
        expect(scroll.totalHeight).toBe(390);
        expect(positions(scroll)[1]).toEqual(['4', 40]);
        scroll.update({ items: rows(4) });
        expect(scroll.totalHeight).toBe(160);
        expect(scroll.hasPinnedItem).toBe(false);
    });

    test('keeps an explicit heading in place while the viewport shows space below the list', () => {
        const scroll = setup();
        const end = scroll.totalHeight - 120;
        scroll.beginFrame(end + 30, '4')({ items: rows(5) });
        expect(scroll.scrollTop).toBe(end + 30);
        scroll.beginFrame(end + 30);
        expect(scroll.scrollTop).toBe(end + 30);
    });

    test('keeps the anchor for a scroll in a list that is too short for a moment', () => {
        const scroll = new TableScroll(rows(100), 120);
        const apply = scroll.beginFrame(2000);
        const loading = Array.from({ length: 10 }, (_, index) => ({ id: 'loading:' + index, estimatedHeight: 40 }));
        apply({ items: loading });
        expect(scroll.scrollTop).toBe(280);
        expect(scroll.isTooShort).toBe(true);
        scroll.moveFrame(230);
        // Another part of the reload does not undo the scroll
        apply({ items: [...rows(1), ...loading] });
        expect(scroll.scrollTop).toBe(270);
        apply({ items: [{ id: 'new', estimatedHeight: 40 }, ...rows(100)] });
        expect(positions(scroll)[1]).toEqual(['49', 10]);
        expect(scroll.isTooShort).toBe(false);
    });

    test('does not scroll past the end after a scroll down from an explicit heading', () => {
        const scroll = setup();
        const apply = scroll.beginFrame(120, '4');
        apply({ items: rows(4) });
        scroll.moveFrame(200);
        apply({ items: rows(5) });
        expect(scroll.scrollTop).toBe(80);
    });

    test('clamps both ends, including empty and short lists', () => {
        const scroll = setup();
        scroll.beginFrame(-10);
        expect(positions(scroll)[0]).toEqual(['0', 0]);
        scroll.beginFrame(500);
        expect(positions(scroll)).toEqual([['7', 0], ['8', 40], ['9', 80]]);
        scroll.update({ items: rows(2) });
        expect(scroll.scrollTop).toBe(0);
        scroll.update({ viewportHeight: 0 });
        expect(scroll.visible).toEqual([]);
        scroll.update({ items: [], viewportHeight: 100 });
        expect(scroll.totalHeight).toBe(0);
        expect(scroll.visible).toEqual([]);
    });

    test('jumps to a distant page and replaces placeholders', () => {
        const scroll = new TableScroll(rows(10000), 80);
        scroll.beginFrame(360000);
        expect(scroll.visible.map(item => item.index)).toEqual([9000, 9001]);
        const items = rows(10000);
        items[9000].id = 'loaded';
        scroll.update({ items });
        expect(positions(scroll)).toEqual([['loaded', 0], ['9001', 40]]);
    });

    test('checks every step of 2000 reproducible sequences', () => {
        for (let seed = 1; seed <= 2000; seed++) {
            runSequence(seed);
        }
    });
});

function runSequence(seed: number) {
    let state = seed;
    function random(limit: number) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 2 ** 32 * limit);
    }

    let items = rows();
    let viewportHeight = 120;
    let offset = 0;
    const heights = new Map<string, number>();
    const scroll = new TableScroll(items, viewportHeight);
    const separate = new TableScroll(items, viewportHeight);

    function layout() {
        let total = 0;
        const all = items.map(({ id, estimatedHeight }, index) => {
            const height = heights.get(id) ?? estimatedHeight;
            const top = total;
            total += height;
            return { id, index, top, height };
        });
        return { total, all };
    }

    for (let step = 0; step < 32; step++) {
        try {
            const before = layout();
            const top = random(3) === 0 ? random(before.total + 100) - 50 : offset;
            const target = Math.max(0, Math.min(top, before.total - viewportHeight));
            const anchor = before.all.find(item => item.top + item.height > Math.max(offset, target) && item.top < target + viewportHeight && target > 0)
                ?? before.all.find(item => item.top + item.height > target);

            if (random(4) === 0) {
                items = items.slice();
                const index = random(items.length + 1);
                if (random(2) || items.length < 2) {
                    items.splice(index, 0, { id: 'new' + step, estimatedHeight: random(80) + 1 });
                } else {
                    items.splice(index, 1);
                }
            }
            if (random(3) === 0) {
                viewportHeight = random(300) + 1;
            }
            const measurements = new Map<string, number>();
            if (random(2)) {
                const id = items[random(items.length)].id;
                measurements.set(id, random(100) + 1);
                heights.set(id, measurements.get(id)!);
            }
            scroll.beginFrame(top)({ items, viewportHeight, measurements });
            const apply = separate.beginFrame(top);
            if (random(2)) {
                apply({ items });
                apply({ measurements });
            } else {
                apply({ measurements });
                apply({ items });
            }
            apply({ viewportHeight });

            const { all, total } = layout();
            const current = all.find(item => item.id === anchor?.id);
            const desired = current && anchor ? target + current.top - anchor.top : target;
            offset = Math.max(0, Math.min(desired, total - viewportHeight));
            const visible = all.filter(item => item.top < offset + viewportHeight && item.top + item.height > offset);
            for (const actual of [scroll, separate]) {
                const window = actual.visible;
                if (actual.scrollTop !== offset || actual.totalHeight !== total || window.length !== visible.length
                    || visible.some(({ id, top, height, index }, i) => window[i].id !== id || window[i].top !== top || window[i].height !== height || window[i].index !== index)) {
                    throw new Error(JSON.stringify({ offset, total, visible, actual: actual.scrollTop, window }));
                }
            }
        } catch (cause) {
            throw new Error(`seed ${seed}, step ${step}`, { cause });
        }
    }
}
