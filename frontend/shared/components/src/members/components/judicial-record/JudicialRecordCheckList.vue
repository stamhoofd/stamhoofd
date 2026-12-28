<template>
    <div class="container">
        <STMessageBox v-for="problem of problems" :key="problem" variant="error" data-testid="judicial-record-check-problem">
            {{ problem }}
        </STMessageBox>
        <STMessageBox v-for="reason of reasonsNotRun" :key="reason" variant="warning" data-testid="judicial-record-check-not-run">
            {{ reason }}
        </STMessageBox>

        <STList>
            <JudicialRecordCheckRow v-for="check of judicialRecordChecksInOrder" :key="check" :check="check" :result="report?.get(check) ?? null" />
        </STList>

        <p v-if="report === null" class="loading-box">
            <Spinner />
            {{ $t('We controleren het uittreksel...') }}
        </p>
    </div>
</template>

<script setup lang="ts">
import Spinner from '#Spinner.vue';
import type { JudicialRecordCheckReport } from '@stamhoofd/structures';
import { JudicialRecordCheck, judicialRecordChecksInOrder, JudicialRecordCheckStatus } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import JudicialRecordCheckRow from './JudicialRecordCheckRow.vue';

const props = defineProps<{
    /** The automatic control, or null while the request that produces it is still running. */
    report: JudicialRecordCheckReport | null;
}>();

/**
 * Why the document itself was refused. A record that is not blank is not a problem with the document: the
 * reviewer reads what is on it, which is what they are here for.
 */
const problems = computed(() => Formatter.uniqueArray(
    (props.report?.failedChecks ?? [])
        .filter(result => result.check !== JudicialRecordCheck.EmptyRecord && result.reason !== '')
        .map(result => result.reason),
));

/**
 * Why checks could not run. Left out when the document was refused: they did not run because of that.
 */
const reasonsNotRun = computed(() => problems.value.length > 0
    ? []
    : Formatter.uniqueArray(
            (props.report?.getChecks() ?? [])
                .filter(result => result.status === JudicialRecordCheckStatus.Pending && result.reason !== '')
                .map(result => result.reason),
        ));
</script>
