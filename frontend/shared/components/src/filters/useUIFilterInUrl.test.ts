import { ComponentWithProperties, ComponentWithPropertiesInstance, formatSearchParams, ReactiveUrl, UrlHelper } from '@stamhoofd/browser-navigation';
import { encodeFilterForUrl } from '@stamhoofd/common-filters/StamhoofdFilterUrl';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { Ref } from 'vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import type { UIFilter } from './UIFilter';
import { UnknownUIFilter } from './UnknownUIFilter';
import { maximumFilterUrlLength, useUIFilterInUrl } from './useUIFilterInUrl';

const cityBuilder = new StringFilterBuilder({ key: 'city', name: 'Gemeente' });
const root = new GroupUIFilterBuilder({
    builders: [
        cityBuilder,
        new NumberFilterBuilder({ key: 'age', name: 'Leeftijd' }),
    ],
});

describe('useUIFilterInUrl', () => {
    let writtenUrls: string[];
    let writtenReactiveUrls: ReactiveUrl[];
    let viewUrl: ReactiveUrl | null;
    let unmounts: (() => Promise<void>)[];
    const toastError = vi.spyOn(Toast, 'error');
    const originalShared = UrlHelper.shared;

    beforeEach(() => {
        writtenUrls = [];
        writtenReactiveUrls = [];
        unmounts = [];
        viewUrl = new ReactiveUrl({ url: 'leden/alle' });
        toastError.mockClear();
        sessionStorage.clear();
    });

    afterEach(async () => {
        for (const unmount of unmounts) {
            await unmount();
        }
        UrlHelper.shared = originalShared;
    });

    function openPage(path: string, filter?: StamhoofdFilter | string) {
        const query = filter === undefined ? '' : '?' + new URLSearchParams({ filter: typeof filter === 'string' ? filter : encodeFilterForUrl(filter) }).toString();
        UrlHelper.shared = new UrlHelper('https://dashboard.stamhoofd.test' + path + query);
    }

    /**
     * Shows a view with the URL viewUrl that uses useUIFilterInUrl, and records the URLs it sets.
     */
    function setup(initial: UIFilter | null = null, options?: Parameters<typeof useUIFilterInUrl>[2]) {
        const selected = ref(initial) as Ref<UIFilter | null>;
        const View = defineComponent({
            setup() {
                useUIFilterInUrl(selected, [root], options);
                return () => h('div');
            },
        });
        const component = new ComponentWithProperties(View, {}, { provide: viewUrl ? { reactive_navigation_url: viewUrl } : {} });
        vi.spyOn(component, 'overrideUrl').mockImplementation((url) => {
            writtenReactiveUrls.push(url!);
            // Without the locale prefix of transformedHref
            writtenUrls.push('/' + url!.url + (url!.query ? '?' + formatSearchParams(url!.query) : ''));
        });
        const { unmount } = render(ComponentWithPropertiesInstance, { props: { component } });
        unmounts.push(async () => await unmount());
        return selected;
    }

    test('restores the filter from the URL of the page and keeps it in the URL', () => {
        const filter: StamhoofdFilter = { $and: [{ city: { $contains: 'Gent & Brugge' } }, { age: { $gte: 12 } }] };
        openPage('/leden/alle', filter);

        const selected = setup();

        expect(selected.value).toBeInstanceOf(GroupUIFilter);
        expect((selected.value as GroupUIFilter).filters).toHaveLength(2);
        expect(selected.value!.build()).toEqual(filter);
        expect(writtenUrls).toEqual([`/leden/alle?filter=($and:!((city:($contains:'Gent+%26+Brugge')),(age:($gte:12))))`]);
        expect(toastError).not.toHaveBeenCalled();
    });

    test('reads the filter of the page only once', () => {
        openPage('/leden/alle', { city: { $contains: 'Gent' } });
        expect(setup().value).not.toBeNull();
        expect(setup().value).toBeNull();
    });

    test('ignores the filter in the URL of another view', () => {
        openPage('/leden/alle/123', { city: { $contains: 'Gent' } });
        expect(setup().value).toBeNull();

        openPage('/leden', { city: { $contains: 'Gent' } });
        expect(setup().value).toBeNull();
        expect(writtenUrls).toEqual([]);
    });

    test('writes changes to the URL and removes the filter when it is back to the default', async () => {
        openPage('/leden/alle');
        const selected = setup();
        expect(writtenUrls).toEqual([]);

        selected.value = root.create();
        await nextTick();
        expect(writtenUrls).toEqual([]);

        // Through the ref, like the views do, so the changes are reactive
        const group = selected.value as GroupUIFilter;
        const city = cityBuilder.create();
        city.value = 'Gent';
        group.filters.push(city);
        await nextTick();
        expect(writtenUrls).toEqual(['/leden/alle?filter=(city:($contains:Gent))']);

        (group.filters[0] as typeof city).value = 'Sint-Niklaas';
        await nextTick();
        expect(writtenUrls.at(-1)).toBe('/leden/alle?filter=(city:($contains:Sint-Niklaas))');

        group.filters.splice(0, 1);
        await nextTick();
        expect(writtenUrls.at(-1)).toBe('/leden/alle');
        expect(writtenUrls).toHaveLength(3);
    });

    test('keeps other query parameters of the view', async () => {
        viewUrl = new ReactiveUrl({ url: 'leden/alle', query: new URLSearchParams({ tab: 'info' }) });
        openPage('/leden/alle', { city: { $contains: 'Gent' } });
        setup();
        await nextTick();
        expect(writtenUrls).toEqual(['/leden/alle?tab=info&filter=(city:($contains:Gent))']);
    });

    test('writes an empty filter when the view starts with a default filter', async () => {
        openPage('/leden/alle');
        const selected = setup(root.fromFilter({ city: { $contains: 'Gent' } }));
        expect(writtenUrls).toEqual([]);

        selected.value = null;
        await nextTick();
        expect(writtenUrls).toEqual(['/leden/alle?filter=!n']);
    });

    test('restores an empty filter over the default filter', () => {
        openPage('/leden/alle', '!n');
        const selected = setup(root.fromFilter({ city: { $contains: 'Gent' } }));
        expect(selected.value).toBeNull();
        expect(writtenUrls).toEqual(['/leden/alle?filter=!n']);
    });

    test('compares with a default filter that changes', async () => {
        let defaultFilter: StamhoofdFilter | null = { city: { $contains: 'Gent' } };
        openPage('/leden/alle');
        const selected = setup(root.fromFilter(defaultFilter), { defaultFilter: () => defaultFilter });
        expect(writtenUrls).toEqual([]);

        defaultFilter = { city: { $contains: 'Brugge' } };
        selected.value = root.fromFilter(defaultFilter);
        await nextTick();
        expect(writtenUrls).toEqual([]);
    });

    test.each([
        ['broken Rison', '(city:($contains:Gent)'],
        ['JSON', '{"city":"Gent"}'],
        ['text', 'Gent'],
    ])('ignores %s with a message and keeps the default filter', (_, text) => {
        openPage('/leden/alle', text);
        const initial = root.fromFilter({ age: { $gte: 12 } });
        const selected = setup(initial);
        expect(selected.value!.build()).toEqual(initial!.build());
        expect(toastError).toHaveBeenCalledWith('De filter in de link is ongeldig en werd genegeerd');
        // The URL shows the filter that is used
        expect(writtenUrls).toEqual(['/leden/alle']);
    });

    test('shows parts it does not know as an unknown filter and keeps them in the URL', () => {
        const filter: StamhoofdFilter = { $and: [{ city: { $contains: 'Gent' } }, { somethingNew: { $in: [1, 2] } }] };
        openPage('/leden/alle', filter);
        const selected = setup();
        const filters = (selected.value as GroupUIFilter).filters;
        expect(filters).toHaveLength(2);
        expect(filters[1]).toBeInstanceOf(UnknownUIFilter);
        expect(selected.value!.build()).toEqual(filter);
        expect(toastError).not.toHaveBeenCalled();
        expect(writtenUrls).toEqual([`/leden/alle?filter=${encodeFilterForUrl(filter).replace(/ /g, '+')}`]);
    });

    test('does nothing for a view without a URL', async () => {
        viewUrl = null;
        openPage('/leden/alle', { city: { $contains: 'Gent' } });
        const selected = setup();
        expect(selected.value).toBeNull();
        selected.value = root.fromFilter({ city: { $contains: 'Brugge' } });
        await nextTick();
        expect(writtenUrls).toEqual([]);
    });

    test('a view that inherits the URL of the view that opened it leaves that URL alone', async () => {
        openPage('/leden/alle', { city: { $contains: 'Gent' } });
        setup();
        expect(writtenUrls).toHaveLength(1);

        // A popup without a URL of its own gets the URL of the table, with the filter that the table wrote
        const tableUrl = viewUrl;
        viewUrl = writtenReactiveUrls[0];
        const popupFilter = setup();
        popupFilter.value = root.fromFilter({ age: { $gte: 12 } });
        await nextTick();

        // Before the table writes a filter, the popup gets the original URL of the table
        viewUrl = tableUrl;
        const otherPopupFilter = setup();
        otherPopupFilter.value = root.fromFilter({ age: { $gte: 18 } });
        await nextTick();

        expect(writtenUrls).toEqual(['/leden/alle?filter=(city:($contains:Gent))']);
    });

    test('a view with the same URL syncs again once the previous one is gone', async () => {
        openPage('/leden/alle');
        setup();
        await unmounts.pop()!();

        const selected = setup();
        selected.value = root.fromFilter({ city: { $contains: 'Gent' } });
        await nextTick();
        expect(writtenUrls).toEqual(['/leden/alle?filter=(city:($contains:Gent))']);
    });

    test('reads the filter like a stored filter: an "of" filter goes inside an "en" root', () => {
        const filter: StamhoofdFilter = { $or: [{ city: { $contains: 'Gent' } }, { age: { $gte: 12 } }] };
        openPage('/leden/alle', filter);
        const selected = setup();
        const rootFilter = selected.value as GroupUIFilter;
        expect(rootFilter.mode).toBe(GroupUIFilterMode.And);
        expect(rootFilter.filters).toHaveLength(1);
        expect((rootFilter.filters[0] as GroupUIFilter).mode).toBe(GroupUIFilterMode.Or);
        expect(rootFilter.build()).toEqual(filter);
    });

    test('leaves a filter that is too long for a URL out of the URL, but keeps using it', async () => {
        openPage('/leden/alle');
        const selected = setup();

        // Each é is 6 characters in the URL (%C3%A9): the limit counts the URL, not the text
        const short = root.fromFilter({ city: { $contains: 'é'.repeat(300) } });
        selected.value = short;
        await nextTick();
        expect(writtenUrls).toHaveLength(1);
        expect(writtenUrls[0].length - '/leden/alle?filter='.length).toBeLessThanOrEqual(maximumFilterUrlLength);

        const long = root.fromFilter({ city: { $contains: 'é'.repeat(400) } });
        selected.value = long;
        await nextTick();
        // The shorter filter that was in the URL is removed, so the URL does not show an older filter
        expect(writtenUrls).toEqual([writtenUrls[0], '/leden/alle']);
        expect(selected.value!.build()).toEqual({ city: { $contains: 'é'.repeat(400) } });

        selected.value = short;
        await nextTick();
        expect(writtenUrls).toHaveLength(3);
        expect(writtenUrls[2]).toBe(writtenUrls[0]);
    });

    const shortFilter: StamhoofdFilter = { city: { $contains: 'é'.repeat(300) } };
    // Each é is 6 characters in the URL (%C3%A9), so this one is over maximumFilterUrlLength
    const longFilter: StamhoofdFilter = { city: { $contains: 'é'.repeat(400) } };
    const storageKey = 'filter:/leden/alle';

    test('keeps a filter that is too long for a URL in sessionStorage until it is short again', async () => {
        openPage('/leden/alle');
        const selected = setup();

        selected.value = root.fromFilter(longFilter);
        await nextTick();
        expect(writtenUrls).toEqual([]);
        expect(sessionStorage.getItem(storageKey)).toBe(encodeFilterForUrl(longFilter));

        selected.value = root.fromFilter(shortFilter);
        await nextTick();
        expect(sessionStorage.getItem(storageKey)).toBeNull();
        expect(writtenUrls).toHaveLength(1);
        expect(writtenUrls[0]).toMatch(/^\/leden\/alle\?filter=/);

        selected.value = root.fromFilter(longFilter);
        await nextTick();
        expect(sessionStorage.getItem(storageKey)).toBe(encodeFilterForUrl(longFilter));

        selected.value = null;
        await nextTick();
        expect(sessionStorage.getItem(storageKey)).toBeNull();
        expect(writtenUrls.at(-1)).toBe('/leden/alle');
        expect(toastError).not.toHaveBeenCalled();
    });

    test('restores a filter that is too long for a URL from sessionStorage after a reload', async () => {
        openPage('/leden/alle');
        const selected = setup();
        selected.value = root.fromFilter(longFilter);
        await nextTick();

        // A reload does not close the view: it starts a new page with a new view
        openPage('/leden/alle');
        viewUrl = new ReactiveUrl({ url: 'leden/alle' });
        const reloaded = setup();
        expect(reloaded.value!.build()).toEqual(longFilter);
        expect(sessionStorage.getItem(storageKey)).toBe(encodeFilterForUrl(longFilter));
        expect(writtenUrls).toEqual([]);
    });

    test('a filter in the URL wins over the one in sessionStorage', () => {
        sessionStorage.setItem(storageKey, encodeFilterForUrl(longFilter));
        openPage('/leden/alle', { city: { $contains: 'Gent' } });
        const selected = setup();
        expect(selected.value!.build()).toEqual({ city: { $contains: 'Gent' } });
        expect(sessionStorage.getItem(storageKey)).toBeNull();
    });

    test('only the view of the page reads the filter in sessionStorage', () => {
        sessionStorage.setItem(storageKey, encodeFilterForUrl(longFilter));
        openPage('/leden/alle/123');
        expect(setup().value).toBeNull();
        // Like the filter in the URL: the view that is not the page starts without it
        expect(sessionStorage.getItem(storageKey)).toBeNull();
    });

    test('reads the filter in sessionStorage only once, and a later view with the same URL leaves it alone', async () => {
        sessionStorage.setItem(storageKey, encodeFilterForUrl(longFilter));
        openPage('/leden/alle');
        const first = setup();
        expect(first.value!.build()).toEqual(longFilter);

        viewUrl = new ReactiveUrl({ url: 'leden/alle' });
        const second = setup();
        expect(second.value).toBeNull();
        expect(sessionStorage.getItem(storageKey)).toBe(encodeFilterForUrl(longFilter));

        // The newer view writes a long filter, then the older view closes: the newer filter stays
        second.value = root.fromFilter({ city: { $contains: 'ë'.repeat(400) } });
        await nextTick();
        await unmounts.shift()!();
        expect(sessionStorage.getItem(storageKey)).toBe(encodeFilterForUrl({ city: { $contains: 'ë'.repeat(400) } }));
    });

    test('keeps using a filter that is too long for a URL when sessionStorage fails', async () => {
        const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        try {
            openPage('/leden/alle');
            const selected = setup();
            selected.value = root.fromFilter(longFilter);
            await nextTick();
            expect(selected.value!.build()).toEqual(longFilter);
            expect(writtenUrls).toEqual([]);
            expect(sessionStorage.getItem(storageKey)).toBeNull();
        } finally {
            setItem.mockRestore();
        }
    });

    test('removes the filter from sessionStorage when the view closes', async () => {
        openPage('/leden/alle');
        const selected = setup();
        selected.value = root.fromFilter(longFilter);
        await nextTick();
        expect(sessionStorage.getItem(storageKey)).not.toBeNull();

        await unmounts.pop()!();
        expect(sessionStorage.getItem(storageKey)).toBeNull();
    });

    test('ignores a broken filter in sessionStorage without a message', () => {
        sessionStorage.setItem(storageKey, '(city:($contains:Gent)');
        openPage('/leden/alle');
        const initial = root.fromFilter({ age: { $gte: 12 } });
        const selected = setup(initial);
        expect(selected.value!.build()).toEqual(initial!.build());
        expect(toastError).not.toHaveBeenCalled();
        expect(sessionStorage.getItem(storageKey)).toBeNull();
    });
});
