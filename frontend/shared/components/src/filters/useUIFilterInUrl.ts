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
 * with a very long URL. The view still uses the filter.
 */
export const maximumFilterUrlLength = 2000;

/**
 * URLs that a view with a filter already keeps its filter in. A view that is shown or presented without a URL of
 * its own inherits the URL of the view that opened it: it must not put its filter in that URL.
 */
const claimedUrls = new WeakSet<ReactiveUrl>();

function normalize(filter: StamhoofdFilter | null): StamhoofdFilter | null {
    return filter === null || isEmptyFilter(filter) ? null : filter;
}

/**
 * Returns the filter in the URL that the page was opened with, but only for the view of that URL: a table
 * behind a popup or a table in a popup on top keeps its own filter. A view reads the filter once, so going
 * to the same view again later starts without it.
 */
function takeFilterFromPageUrl(url: ReactiveUrl): string | null {
    const pageParts = UrlHelper.shared.getParts();
    const viewParts = UrlHelper.trim(url.matched).split('/').filter(part => part.length > 0);
    if (pageParts.join('/') !== viewParts.join('/')) {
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
 * unless `defaultFilter` returns another one.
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

    const text = takeFilterFromPageUrl(viewUrl);
    if (text !== null) {
        restore(text);
    }

    function restore(text: string) {
        try {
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
                throw new Error('No filter builder can read the filter in the URL');
            }
            selectedUIFilter.value = uiFilter;
        } catch (e) {
            console.error('Ignored the filter in the URL', text, e);
            Toast.error($t('De filter in de link is ongeldig en werd genegeerd')).show();
        }
    }

    /**
     * The filter as it goes in the URL: null for the default filter, and for a filter that is too long for a URL.
     */
    function getUrlText(filter: StamhoofdFilter | null): { text: string | null; tooLong: boolean } {
        const text = encodeFilterForUrl(normalize(filter));
        if (text === encodeFilterForUrl(getDefaultFilter())) {
            return { text: null, tooLong: false };
        }
        const urlLength = formatSearchParams(new URLSearchParams([[filterUrlParameter, text]])).length - filterUrlParameter.length - 1;
        return urlLength > maximumFilterUrlLength ? { text: null, tooLong: true } : { text, tooLong: false };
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

    let wasTooLong = false;

    watch(() => selectedUIFilter.value?.build() ?? null, (filter) => {
        let text: string | null;
        let tooLong = false;
        try {
            ({ text, tooLong } = getUrlText(filter));
        } catch (e) {
            // A filter with a value that has no place in a URL: keep the URL without it
            console.error('Could not write the filter in the URL', e);
            text = null;
        }
        // Once when the filter becomes too long, not again for every change while it stays too long
        if (tooLong && !wasTooLong) {
            Toast.info($t('Deze filter is te lang voor de link en verdwijnt als je de pagina herlaadt')).show();
        }
        wasTooLong = tooLong;
        if (text === lastText) {
            return;
        }
        lastText = text;
        setUrl(text);
    }, { immediate: true });
}
