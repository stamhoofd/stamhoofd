<template>
    <STMenu :title="range.label" :submit-label="$t('%bt')" @submit="apply">
        <template #prefix>
            <STMenuField>
                <div class="dates">
                    <STInputBox :label="$t('%TA')" width="full" :error="!start && isSubmitted ? $t('%yx') : undefined">
                        <DateSelection v-model="start" :label="$t('%TA')" :required="false" :max="range.max" :invalid="!start && isSubmitted" calendar="click" keep-focus data-testid="statistics-range-start" />
                    </STInputBox>
                    <STInputBox :label="$t('%3w')" width="full" :error="endError">
                        <DateSelection v-model="end" :label="$t('%3w')" :required="false" :max="range.max" :invalid="!!endError" calendar="click" keep-focus data-testid="statistics-range-end" />
                    </STInputBox>
                </div>
            </STMenuField>
        </template>
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import DateSelection from '@stamhoofd/components/inputs/DateSelection.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuField from '@stamhoofd/ui/overlays/STMenuField.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, nextTick, ref } from 'vue';
import type { StatisticsChoice } from './StatisticsChoice';

/** The first and last day of a period, as a second view in the menu of a StatisticsDropdownButton. */
const props = defineProps<{
    range: NonNullable<StatisticsChoice['range']>;
}>();

const dismiss = useDismiss();
const start = ref<Date | null>(props.range.initial.start);
const end = ref<Date | null>(props.range.initial.end);
const isSubmitted = ref(false);
const isReversed = computed(() => !!start.value && !!end.value && Formatter.dateIso(end.value) < Formatter.dateIso(start.value));

const endError = computed(() => {
    if (!isSubmitted.value) {
        return undefined;
    }
    return !end.value ? $t('%yx') : isReversed.value ? $t('De einddatum ligt voor de begindatum') : undefined;
});

async function apply() {
    // Enter in a date field saves the date first
    await nextTick();
    isSubmitted.value = true;
    if (!start.value || !end.value || isReversed.value) {
        return;
    }
    props.range.choose({ start: start.value, end: end.value });
    await dismiss({ force: true });
}
</script>

<style lang="scss" scoped>
.dates {
    display: flex;
    flex-direction: column;
}
</style>
