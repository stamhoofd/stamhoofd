<template>
    <div class="judicial-record-check-list">
        <STList>
            <JudicialRecordCheckRow
                v-for="row in rows"
                :key="row.result.check"
                :result="row.result"
                :reason="row.reason"
            />
        </STList>

        <p v-if="report === null" class="loading-box">
            <Spinner />
            {{ $t('We controleren je uittreksel...') }}
        </p>
    </div>
</template>

<script setup lang="ts">
import Spinner from '#Spinner.vue';
import STList from '#layout/STList.vue';
import { JudicialRecordCheckReport, JudicialRecordCheckResult, JudicialRecordCheckStatus, judicialRecordChecksInOrder } from '@stamhoofd/structures';
import { computed } from 'vue';
import JudicialRecordCheckRow from './JudicialRecordCheckRow.vue';

const props = defineProps<{
    /** The automatic control, or null while the request that produces it is still running. */
    report: JudicialRecordCheckReport | null;
}>();

/**
 * While the request runs we have no results yet, so the checks we are about to run are listed
 * without a verdict. The rows are the same ones that will carry the answer, so nothing jumps.
 */
const checks = computed((): JudicialRecordCheckResult[] => {
    if (props.report === null) {
        return judicialRecordChecksInOrder.map(check => JudicialRecordCheckResult.create({ check, status: JudicialRecordCheckStatus.Pending }));
    }

    return props.report.getChecks();
});

/**
 * The same sentence is only said once. When a signature does not hold, the four content checks are
 * all pending for that one reason, and the backend puts that reason on each of them - it has no way
 * to know they will end up under each other in a list. Printing it four times would read as four
 * problems.
 */
const rows = computed((): { result: JudicialRecordCheckResult; reason: string | null }[] => {
    const said = new Set<string>();

    return checks.value.map((result) => {
        const reason = result.reason !== '' && !said.has(result.reason) ? result.reason : null;
        said.add(result.reason);

        return { result, reason };
    });
});
</script>
