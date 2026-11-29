<template>
    <div class="st-view judicial-record-queue-view">
        <STNavigationBar :title="$t('Na te kijken uittreksels')" />

        <main>
            <h1>{{ $t('Na te kijken uittreksels') }}</h1>

            <p class="style-description">
                {{ $t('Enkel uittreksels die niet automatisch beoordeeld konden worden komen hier terecht.') }}
            </p>

            <div class="input-with-buttons">
                <div>
                    <form class="input-icon-container icon search small gray" @submit.prevent="blurFocus">
                        <input v-model="searchQuery" class="input" name="search" type="search" inputmode="search" enterkeyhint="search" autocorrect="off" autocomplete="off" :spellcheck="false" autocapitalize="off" :placeholder="$t('Zoeken')" data-testid="judicial-record-queue-search">
                    </form>
                </div>
            </div>

            <STList v-if="fetcher.objects.length">
                <STListItem v-for="member of fetcher.objects" :key="member.id" :selectable="true" data-testid="judicial-record-queue-row" @click="review(member)">
                    <h3 class="style-title-list">
                        {{ member.patchedMember.details.name }}
                    </h3>
                    <p class="style-description-small">
                        {{ member.judicialRecord.description }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <InfiniteObjectFetcherEnd :empty-message="$t('Er zijn geen uittreksels om na te kijken.')" :fetcher="fetcher" />
        </main>
    </div>
</template>

<script setup lang="ts">
import { useShow } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';
import { JudicialRecordStatus } from '@stamhoofd/structures';
import { ref, watchEffect } from 'vue';
import { AsyncComponent } from '../containers/AsyncComponent';
import { useMembersObjectFetcher } from '#fetchers/useMembersObjectFetcher.ts';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import type { NavigationActions } from '../types/NavigationActions';

const show = useShow();
const searchQuery = ref('');

/**
 * Members waiting on a reviewer. Asked of the member list rather than of the records, because the status is
 * derived from the record together with the member's responsibilities and age - a record whose member no longer
 * needs an extract is not waiting on anybody.
 */
const fetcher = useInfiniteObjectFetcher<PlatformMember>(useMembersObjectFetcher({
    get requiredFilter() {
        return { judicialRecordStatus: JudicialRecordStatus.UnderReview };
    },
}));

watchEffect(() => {
    fetcher.setSearchQuery(searchQuery.value);
});

function blurFocus() {
    (document.activeElement as HTMLElement | null)?.blur();
}

/**
 * The waiting members, in the order the list shows them, so the arrows in the review screen walk the list.
 *
 * Members that were decided meanwhile stay in `fetcher.objects` until it is refetched, and are stepped over:
 * the list is what someone is working through, but a record nobody is waiting on is not part of that work.
 */
function waitingAfter(member: PlatformMember, direction: 1 | -1): PlatformMember | null {
    const index = fetcher.objects.findIndex(m => m.id === member.id);

    if (index === -1) {
        return null;
    }

    const rest = direction === 1
        ? fetcher.objects.slice(index + 1)
        : fetcher.objects.slice(0, index).reverse();

    return rest.find(m => m.judicialRecord.status === JudicialRecordStatus.UnderReview) ?? null;
}

function reviewComponent(member: PlatformMember) {
    return AsyncComponent(() => import('./JudicialRecordReviewView.vue'), {
        member,
        getPrevious: (current: PlatformMember) => waitingAfter(current, -1),
        getNext: (current: PlatformMember) => waitingAfter(current, 1),

        // A decision is the end of this member, so the screen moves on to the next one that is waiting
        savedHandler: async (navigate: NavigationActions) => {
            const next = waitingAfter(member, 1);

            if (next === null) {
                await navigate.pop({ force: true });
                return;
            }

            await navigate.show({ components: [reviewComponent(next)], replace: 1, animated: false });
        },
    });
}

/** Full screen rather than a popup: the document is the point, and it needs the room. */
async function review(member: PlatformMember) {
    await show({ components: [reviewComponent(member)] });
}
</script>
