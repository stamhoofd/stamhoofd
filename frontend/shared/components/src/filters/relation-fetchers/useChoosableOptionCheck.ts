import { reportBrowserException } from '#errors/reportCaughtException';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { shallowReactive } from 'vue';
import type { RelationFetcher } from '../RelationFetcher';

/**
 * Checks whether a relation filter has an option the admin can choose, such as an activity whose registrations they
 * can read. Pass the result as `allowCreation`, so a filter without one is not offered instead of opening to an empty
 * list.
 *
 * The check starts right away and the returned function is reactive: it returns true until the check finished, and
 * stays true when the check fails. Without an organization, or with full access to it, the admin can choose every
 * group of the organization (`canFilterOnGroup`), so there is no check. An activity list can then still open without
 * choices, when it only has national activities that the admin cannot filter on.
 */
export function useChoosableOptionCheck() {
    const auth = useAuth();
    const organization = useOrganization();
    const results = shallowReactive(new Map<string, boolean>());
    const started = new Set<string>();

    return <OBJECT extends { id: string }, T extends string | number | Date | null | boolean>(relationFetcher: RelationFetcher<OBJECT, T>): (() => boolean) => {
        if (!organization.value || auth.hasFullAccess()) {
            return () => true;
        }
        // One check per list, also for the same list in another filter or when the filter builders are created again
        const key = JSON.stringify([relationFetcher.fetcher.requiredFilter ?? null, relationFetcher.filter ?? null]);
        if (!started.has(key)) {
            started.add(key);
            relationFetcher.hasChoosableOption().then((hasOption) => {
                results.set(key, hasOption);
            }).catch((error: unknown) => {
                reportBrowserException('browser.components.choosable_option_check', error);
            });
        }
        return () => results.get(key) ?? true;
    };
}
