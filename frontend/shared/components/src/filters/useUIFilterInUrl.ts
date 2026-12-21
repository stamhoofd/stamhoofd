import { formatSearchParams, ReactiveUrl, UrlHelper, useUrl } from '@stamhoofd/browser-navigation';
import { decodeFilterFromUrl, encodeFilterForUrl } from '@stamhoofd/common-filters/StamhoofdFilterUrl';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { isEmptyFilter } from '@stamhoofd/structures';
import type { MaybeRefOrGetter, Ref } from 'vue';
import { onScopeDispose, toValue, watch } from 'vue';

import { GroupUIFilterBuilder } from './GroupUIFilter';
import type { UIFilter, UIFilterBuilders } from './UIFilter';

/**
 * Name of the query parameter that holds the filter, e.g. `/leden/alle?filter=(city:($contains:Gent))`.
 */
export const filterUrlParameter = 'filter';

/**
 * A longer filter, as written in the URL (percent-encoded), stays out of the URL: servers and CDNs can refuse a page
 * with a very long URL. The view keeps it in the sessionStorage of the tab instead, so it survives a reload.
 */
export const maximumFilterUrlLength = 2000;

/**
 * Key in sessionStorage of the filter of the view with this URL, when that filter is too long for the URL.
 */
function getStoredFilterKey(url: ReactiveUrl): string {
    return 'filter:/' + getPathParts(url).join('/');
}

function getPathParts(url: ReactiveUrl): string[] {
    return UrlHelper.trim(url.matched).split('/').filter(part => part.length > 0);
}

function readStoredFilter(key: string): string | null {
    try {
        return sessionStorage.getItem(key);
    } catch (e) {
        console.error('Could not read the filter from sessionStorage', e);
        return null;
    }
}

/**
 * The view that last wrote each key in sessionStorage. Only that view removes the key, so another view with the
 * same URL does not remove the filter of a view that is still open.
 */
const storedFilterOwners = new Map<string, symbol>();

/**
 * Pages (UrlHelper.shared) whose filter in sessionStorage a view already read: like the filter in the URL of the
 * page, only the first view of the page URL reads it.
 */
const pagesWithReadStoredFilter = new WeakSet<UrlHelper>();

function writeStoredFilter(key: string, text: string | null) {
    try {
        if (text === null) {
            sessionStorage.removeItem(key);
        } else {
            sessionStorage.setItem(key, text);
        }
    } catch (e) {
        console.error('Could not write the filter to sessionStorage', e);
    }
}

/**
 * URLs that a view with a filter already keeps its filter in. A view that is shown or presented without a URL of
 * its own inherits the URL of the view that opened it: it must not put its filter in that URL.
 */
const claimedUrls = new WeakSet<ReactiveUrl>();

function normalize(filter: StamhoofdFilter | null): StamhoofdFilter | null {
    return filter === null || isEmptyFilter(filter) ? null : filter;
}

function isPageUrl(url: ReactiveUrl): boolean {
    return UrlHelper.shared.getParts().join('/') === getPathParts(url).join('/');
}

/**
 * Returns the filter in sessionStorage for the view of the page URL, once per page, like takeFilterFromPageUrl.
 */
function takeStoredFilterOfPage(url: ReactiveUrl): string | null {
    if (!isPageUrl(url) || pagesWithReadStoredFilter.has(UrlHelper.shared)) {
        return null;
    }
    pagesWithReadStoredFilter.add(UrlHelper.shared);
    return readStoredFilter(getStoredFilterKey(url));
}

/**
 * Returns the filter in the URL that the page was opened with, but only for the view of that URL: a table
 * behind a popup or a table in a popup on top keeps its own filter. A view reads the filter once, so going
 * to the same view again later starts without it.
 */
function takeFilterFromPageUrl(url: ReactiveUrl): string | null {
    if (!isPageUrl(url)) {
        return null;
    }
    const query = UrlHelper.shared.getSearchParams();
    const text = query.get(filterUrlParameter);
    query.delete(filterUrlParameter);
    return text;
}

/**
 * Keeps the filter of a view in the URL, so reloading the page or opening a shared link shows the same filter.
 * Changes replace the URL instead of adding a history entry.
 *
 * The URL only holds the filter when it differs from the default filter: the filter the view starts with,
 * unless `defaultFilter` returns another one. A filter that is too long for the URL goes in sessionStorage
 * instead, until it is short enough again, it is cleared or the view closes. A filter in the URL of the page
 * wins over the one in sessionStorage.
 * See packages/common/filters/README.md for the format.
 */
export function useUIFilterInUrl(selectedUIFilter: Ref<UIFilter | null>, builders: MaybeRefOrGetter<UIFilterBuilders | null | undefined>, options: { defaultFilter?: () => StamhoofdFilter | null } = {}) {
    const urlHelpers = useUrl();
    const viewUrl = urlHelpers.getUrl();
    if (!viewUrl || claimedUrls.has(viewUrl)) {
        return;
    }
    const ownUrls = [viewUrl];
    claimedUrls.add(viewUrl);
    onScopeDispose(() => {
        for (const url of ownUrls) {
            claimedUrls.delete(url);
        }
    });

    const initialFilter = normalize(selectedUIFilter.value?.build() ?? null);
    const getDefaultFilter = () => normalize(options.defaultFilter ? options.defaultFilter() : initialFilter);

    const storageKey = getStoredFilterKey(viewUrl);
    const storageOwner = Symbol('useUIFilterInUrl');
    function setStoredFilter(text: string | null) {
        if (text !== null) {
            storedFilterOwners.set(storageKey, storageOwner);
            writeStoredFilter(storageKey, text);
            return;
        }
        const owner = storedFilterOwners.get(storageKey);
        if (owner === undefined || owner === storageOwner) {
            storedFilterOwners.delete(storageKey);
            writeStoredFilter(storageKey, null);
        }
    }
    onScopeDispose(() => {
        if (storedFilterOwners.get(storageKey) === storageOwner) {
            setStoredFilter(null);
        }
    });

    const text = takeFilterFromPageUrl(viewUrl);
    if (text !== null) {
        try {
            restore(text);
        } catch (e) {
            console.error('Ignored the filter in the URL', text, e);
            Toast.error($t('De filter in de link is ongeldig en werd genegeerd')).show();
        }
    } else {
        const storedText = takeStoredFilterOfPage(viewUrl);
        if (storedText !== null) {
            try {
                restore(storedText);
            } catch (e) {
                console.error('Ignored the filter in sessionStorage', storedText, e);
            }
        }
    }

    function restore(text: string) {
        const filter = normalize(decodeFilterFromUrl(text));
        if (filter !== null && typeof filter !== 'object') {
            throw new Error('A filter is an object or an array');
        }
        if (filter === null) {
            selectedUIFilter.value = null;
            return;
        }
        const builder = toValue(builders)?.[0];
        // Like other stored filters: simplified, and an "of" filter inside an "en" root
        const uiFilter = builder instanceof GroupUIFilterBuilder ? builder.fromStoredFilter(filter) : (builder?.fromFilter(filter) ?? null);
        if (!uiFilter) {
            throw new Error('No filter builder can read the filter');
        }
        selectedUIFilter.value = uiFilter;
    }

    /**
     * The filter as it goes in the URL and in sessionStorage. Both are null for the default filter, and at most one
     * of them holds the filter: sessionStorage only when the filter is too long for the URL.
     */
    function getFilterTexts(filter: StamhoofdFilter | null): { urlText: string | null; storedText: string | null } {
        const text = encodeFilterForUrl(normalize(filter));
        if (text === encodeFilterForUrl(getDefaultFilter())) {
            return { urlText: null, storedText: null };
        }
        const urlLength = formatSearchParams(new URLSearchParams([[filterUrlParameter, text]])).length - filterUrlParameter.length - 1;
        return urlLength > maximumFilterUrlLength ? { urlText: null, storedText: text } : { urlText: text, storedText: null };
    }

    function setUrl(text: string | null) {
        const query = new URLSearchParams(viewUrl!.query ?? undefined);
        if (text === null) {
            query.delete(filterUrlParameter);
        } else {
            query.set(filterUrlParameter, text);
        }
        const url = new ReactiveUrl({ url: viewUrl!.url, matched: viewUrl!.matched, query: query.size > 0 ? query : null });
        ownUrls.push(url);
        claimedUrls.add(url);
        urlHelpers.overrideUrl(url);
    }

    // After reading the URL of the page, always write it: the view URL does not have the query string of the page
    let lastText: string | null | undefined = text !== null ? undefined : (viewUrl.query?.get(filterUrlParameter) ?? null);

    watch(() => selectedUIFilter.value?.build() ?? null, (filter) => {
        let text: string | null;
        let storedText: string | null;
        try {
            ({ urlText: text, storedText } = getFilterTexts(filter));
        } catch (e) {
            // A filter with a value that has no place in a URL: keep the URL without it
            console.error('Could not write the filter in the URL', e);
            text = null;
            storedText = null;
        }
        setStoredFilter(storedText);
        if (text === lastText) {
            return;
        }
        lastText = text;
        setUrl(text);
    }, { immediate: true });
}
