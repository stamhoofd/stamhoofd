import { reportBrowserException } from '#errors/reportCaughtException';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import { Request } from '@stamhoofd/common-networking';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import type { ComputedRef } from 'vue';
import { computed, ref, shallowReactive } from 'vue';

/** The endpoints return at most 100 objects at once. */
const maxObjectsPerRequest = 100;

/**
 * Looks up objects by id, and loads the ones that were not loaded yet. The ids asked for at the same moment load in one
 * request. `get` is reactive and returns null until the object arrives, or when it does not exist (anymore).
 * @param key The key to filter the objects on by their id.
 * @param getScope A filter most of the objects match, such as the group they were selected in. Some administrators only
 * get to see members when they are filtered on a group they can access. Objects outside of it are requested without it.
 */
export function useObjectsById<O extends { id: string }>(fetcher: ObjectFetcher<O>, key: string, getId: (object: O) => string | null, getScope?: () => StamhoofdFilter | null): { get: (id: string) => O | null; loading: ComputedRef<boolean> } {
    const objects = shallowReactive(new Map<string, O>());
    const requested = new Set<string>();
    let pending: string[] = [];
    const requests = ref(0);

    async function fetchObjects(ids: string[], scope: StamhoofdFilter | null) {
        const filter: StamhoofdFilter = { [key]: { $in: ids } };
        const { results } = await fetcher.fetch(new LimitedFilteredRequest({ filter: scope ? { $and: [filter, scope] } : filter, limit: ids.length }), { shouldRetry: false });
        for (const object of results) {
            const id = getId(object);
            if (id !== null) {
                objects.set(id, object);
            }
        }
    }

    async function load(ids: string[]) {
        requests.value += 1;
        const scope = getScope?.() ?? null;
        let error: unknown = null;
        for (const requestScope of scope ? [scope, null] : [null]) {
            const missing = ids.filter(id => !objects.has(id));
            if (missing.length === 0) {
                break;
            }
            try {
                await fetchObjects(missing, requestScope);
            } catch (e) {
                error = e;
            }
        }
        // Without any object the names are shown like those of objects that do not exist anymore
        if (error && !ids.some(id => objects.has(id)) && !Request.isAbortError(error) && !Request.isNetworkError(error)) {
            reportBrowserException('browser.components.email_recipient_filter_names', error);
        }
        requests.value -= 1;
    }

    function loadPending() {
        const ids = pending;
        pending = [];
        for (let i = 0; i < ids.length; i += maxObjectsPerRequest) {
            void load(ids.slice(i, i + maxObjectsPerRequest));
        }
    }

    return {
        get(id) {
            if (!requested.has(id)) {
                requested.add(id);
                pending.push(id);
                if (pending.length === 1) {
                    queueMicrotask(loadPending);
                }
            }
            return objects.get(id) ?? null;
        },
        loading: computed(() => requests.value > 0),
    };
}
