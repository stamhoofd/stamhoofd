import type { InfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher';
import { afterEach, expect, test, vi } from 'vitest';
import { createApp } from 'vue';
import InfiniteObjectFetcherEnd from './InfiniteObjectFetcherEnd.vue';

afterEach(() => {
    vi.unstubAllGlobals();
});

test('uses the latest position when the browser reports several at once', () => {
    let report!: (entries: { isIntersecting: boolean }[]) => void;
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: typeof report) {
            report = callback;
        }

        observe() {}
        disconnect() {}
    });

    const setReachedEnd = vi.fn();
    const app = createApp(InfiniteObjectFetcherEnd, {
        fetcher: { objects: [], hasMoreObjects: true, errorState: null, setReachedEnd } as unknown as InfiniteObjectFetcher<{ id: string }>,
        emptyMessage: '',
    });
    app.config.globalProperties.$t = (key: string) => key;
    app.mount(document.createElement('div'));

    // A busy browser reports the position before and after the view slid in together
    report([{ isIntersecting: false }, { isIntersecting: true }]);
    expect(setReachedEnd).toHaveBeenLastCalledWith(true);

    report([{ isIntersecting: true }, { isIntersecting: false }]);
    expect(setReachedEnd).toHaveBeenLastCalledWith(false);
    app.unmount();
});
