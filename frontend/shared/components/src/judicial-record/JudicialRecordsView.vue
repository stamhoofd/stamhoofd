<template>
    <div class="st-view judicial-records-view">
        <STNavigationBar :title="$t('%aAd')" />

        <main>
            <h1>{{ $t('%aAd') }}</h1>

            <JudicialRecordSecurityKeyNotice v-if="hasSecurityKey === false" @add="addSecurityKey()" />

            <STList class="illustration-list">
                <STListItem :selectable="true" class="left-center right-stack" data-testid="judicial-records-review" @click="openReview">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/magnifier.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%aEI') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%aAk') }}
                    </p>
                    <template #right>
                        <span v-if="waitingCount" class="style-bubble primary" data-testid="judicial-records-waiting-count">{{ waitingCount }}</span>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center right-stack" data-testid="judicial-records-missing" @click="openMissing">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/missing-data.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%aEa') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%aEZ') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <!-- On a platform the extracts are encrypted for the keys of the platform, not for those of an organization -->
                <SecurityKeysListItem v-if="auth.hasFullAccess() && (STAMHOOFD.userMode === 'organization' || !organization)" />
            </STList>
        </main>
    </div>
</template>

<script setup lang="ts">
import { reportBrowserException } from '#errors/reportCaughtException';
import { useShow } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest, JudicialRecordReviewDecision, JudicialRecordStatus } from '@stamhoofd/structures';
import { onActivated, onMounted, ref } from 'vue';
import { AsyncComponent } from '../containers/AsyncComponent';
import { useJudicialRecordsObjectFetcher } from '../fetchers/useJudicialRecordsObjectFetcher';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import { useAuth } from '../hooks/useAuth';
import { useOrganization } from '../hooks/useOrganization';
import SecurityKeysListItem from '../security-keys/SecurityKeysListItem.vue';
import { useHasSecurityKey } from '../security-keys/useHasSecurityKey.ts';
import JudicialRecordSecurityKeyNotice from './JudicialRecordSecurityKeyNotice.vue';

const show = useShow();
const auth = useAuth();
const organization = useOrganization();
const { hasSecurityKey, addSecurityKey } = useHasSecurityKey();
const fetcher = useJudicialRecordsObjectFetcher();

/** Null until it is known, and when it could not be asked: the list is still worth opening without it. */
const waitingCount = ref<number | null>(null);

async function loadWaitingCount() {
    try {
        waitingCount.value = await fetcher.fetchCount(new CountFilteredRequest({
            filter: { reviewDecision: JudicialRecordReviewDecision.UnderReview },
        }));
    } catch (error) {
        reportBrowserException('browser.components.judicial_records_view', error);
        console.error(error);
    }
}

// Also when coming back from the table, where extracts were decided meanwhile
onMounted(loadWaitingCount);
onActivated(loadWaitingCount);

/** A temporary rejection asks the member for another extract, so they are as missing as one who never uploaded. */
const missingFilter: StamhoofdFilter = {
    judicialRecordStatus: {
        $in: [JudicialRecordStatus.Required, JudicialRecordStatus.TemporarilyRejected],
    },
};

async function openReview() {
    await show({ components: [AsyncComponent(() => import('./JudicialRecordsTableView.vue'), {})] });
}

/** The member table with a filter already set, so every action a member table has works on them. */
async function openMissing() {
    await show({
        components: [
            AsyncComponent(() => import('../members/MembersTableView.vue'), {
                customTitle: $t('%aEa'),
                customFilter: missingFilter,
            }),
        ],
    });
}
</script>
