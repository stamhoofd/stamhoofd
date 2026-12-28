import { reportBrowserException } from '#errors/reportCaughtException';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { CountFilteredRequest, JudicialRecordReviewDecision } from '@stamhoofd/structures';
import type { ComputedRef, Ref } from 'vue';
import { computed, ref, toRaw, watch } from 'vue';
import { useJudicialRecordsObjectFetcher } from '../fetchers/useJudicialRecordsObjectFetcher';
import { useContext } from '../hooks/useContext';
import { useVisibilityChange } from '../hooks/useVisibilityChange';

type WaitingCount = { count: Ref<number | null>; lastRequest: number };

/** Shared per session, so the menu follows what a reviewer decides deeper in the application. */
const waitingCounts = new WeakMap<SessionContext, WaitingCount>();

/** How many extracts wait for a reviewer. Null until it is known. Only ask for it for someone who may review. */
export function useWaitingJudicialRecords(): { waitingCount: ComputedRef<number | null>; reloadWaitingCount: () => Promise<void> } {
    const context = useContext();
    const fetcher = useJudicialRecordsObjectFetcher();

    function getShared() {
        const key = toRaw(context.value);
        let shared = waitingCounts.get(key);
        if (!shared) {
            shared = { count: ref(null), lastRequest: 0 };
            waitingCounts.set(key, shared);
        }
        return shared;
    }

    async function reloadWaitingCount() {
        const shared = getShared();
        const request = ++shared.lastRequest;

        try {
            const count = await fetcher.fetchCount(new CountFilteredRequest({
                filter: { reviewDecision: JudicialRecordReviewDecision.UnderReview },
            }));

            // A slower, older answer would bring back extracts that were decided meanwhile
            if (request === shared.lastRequest) {
                shared.count.value = count;
            }
        } catch (error) {
            // Everything that shows the number still works without it
            reportBrowserException('browser.components.waiting_judicial_records', error);
            console.error(error);
        }
    }

    return {
        waitingCount: computed(() => getShared().count.value),
        reloadWaitingCount,
    };
}

/** The badge of the tab with the extracts: empty when nothing waits or the user may not review. */
export function useWaitingJudicialRecordsBadge(canReview: Ref<boolean>): ComputedRef<string> {
    const { waitingCount, reloadWaitingCount } = useWaitingJudicialRecords();

    async function reload() {
        if (canReview.value) {
            await reloadWaitingCount();
        }
    }

    watch(canReview, reload, { immediate: true });

    // Members deliver new extracts while the dashboard stays open
    useVisibilityChange(reload);

    return computed(() => canReview.value && waitingCount.value ? waitingCount.value.toString() : '');
}
