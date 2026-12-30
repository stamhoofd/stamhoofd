import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { Ref } from 'vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import { TabBarItem, TabBarItemGroup } from '../containers/TabBarItem';
import { useWaitingJudicialRecords, useWaitingJudicialRecordsBadge } from './useWaitingJudicialRecords';

afterEach(() => {
    vi.restoreAllMocks();
});

/** The menu, and a reviewer somewhere else in the same session. */
function setup({ canReview = ref(true), counts }: { canReview?: Ref<boolean>; counts: (number | Promise<number> | Error)[] }) {
    const request = vi.fn().mockImplementation(async () => {
        const count = await counts.shift();
        if (count instanceof Error) {
            throw count;
        }
        return { data: { count } };
    });
    let badge!: Ref<string>;
    let reload!: () => Promise<void>;

    const Menu = defineComponent({
        setup() {
            badge = useWaitingJudicialRecordsBadge(canReview);
            return () => h('div');
        },
    });
    const Review = defineComponent({
        setup() {
            reload = useWaitingJudicialRecords().reloadWaitingCount;
            return () => h('div');
        },
    });
    render(defineComponent({ render: () => [h(Menu), h(Review)] }), {
        global: { provide: { $context: { organization: null, authenticatedServer: { request } } } },
    });

    return { badge, reload, request, canReview };
}

test('the menu follows what a reviewer decides elsewhere', async () => {
    const { badge, reload } = setup({ counts: [2, 1, 0] });
    await expect.poll(() => badge.value).toBe('2');

    await reload();
    expect(badge.value).toBe('1');

    await reload();
    expect(badge.value).toBe('');
});

test('asks nothing for someone who may not review, until they may', async () => {
    const { badge, request, canReview } = setup({ canReview: ref(false), counts: [4] });
    await nextTick();
    expect(request).not.toHaveBeenCalled();
    expect(badge.value).toBe('');

    canReview.value = true;
    await expect.poll(() => badge.value).toBe('4');

    canReview.value = false;
    expect(badge.value).toBe('');
});

test('an older answer that arrives late does not bring back decided extracts', async () => {
    let answerFirst!: (count: number) => void;
    const { badge, reload, request } = setup({ counts: [new Promise<number>(resolve => answerFirst = resolve), 1] });

    await reload();
    expect(badge.value).toBe('1');

    answerFirst(2);
    await request.mock.results[0].value;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(badge.value).toBe('1');
});

test('keeps the last number when asking for a new one fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { badge, reload } = setup({ counts: [3, new Error('offline')] });
    await expect.poll(() => badge.value).toBe('3');

    await reload();
    expect(badge.value).toBe('3');
});

test('the group of the tab adds the extracts to the news', async () => {
    const { badge, reload } = setup({ counts: [1, 0] });
    const news = ref('3');
    const group = new TabBarItemGroup({
        id: 'more',
        name: 'Meer',
        icon: 'category',
        items: [
            new TabBarItem({ name: 'Uittreksels', icon: 'privacy', badge }),
            new TabBarItem({ name: 'Wat is er nieuw?', icon: 'gift', badge: news }),
        ],
    });
    await expect.poll(() => group.badge).toBe('4');

    await reload();
    expect(group.badge).toBe('3');

    news.value = '';
    expect(group.badge).toBe('');
});
