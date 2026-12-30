<template>
    <STListItem left-align="center" data-testid="judicial-record-check">
        <template #left>
            <STIcon :name="getIcon(check)" size="medium" />
        </template>

        <STListItemTitle :title="getTitle(check)" />

        <template v-if="appearance" #right>
            <STIcon :name="appearance.icon" :variant="appearance.variant" :label="appearance.label" size="medium" />
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import type { JudicialRecordCheck, JudicialRecordCheckResult } from '@stamhoofd/structures';
import { JudicialRecordCheckStatus } from '@stamhoofd/structures';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed } from 'vue';
import { useJudicialRecordCheckTranslations } from './useJudicialRecordCheckTranslations';

const props = defineProps<{
    check: JudicialRecordCheck;

    /** Null while the checks are still running, which is not the same as a check without a verdict. */
    result: JudicialRecordCheckResult | null;
}>();

const { getTitle, getIcon } = useJudicialRecordCheckTranslations();

const appearances: Record<JudicialRecordCheckStatus, { icon: string; variant?: IconVariant; label: string }> = {
    [JudicialRecordCheckStatus.Passed]: { icon: 'success', variant: 'success', label: $t('In orde') },
    [JudicialRecordCheckStatus.Failed]: { icon: 'canceled', variant: 'error', label: $t('Niet in orde') },
    [JudicialRecordCheckStatus.Pending]: { icon: 'help', label: $t('Niet gecontroleerd') },
};
const appearance = computed(() => props.result === null ? null : appearances[props.result.status]);
</script>
