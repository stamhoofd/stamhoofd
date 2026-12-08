<template>
    <FloatInput v-model="amount" :min="1" :disabled="disabled" :suffix="suffix" :fraction-digits="0" :round-fraction-digits="0">
        <template #right>
            <button class="button icon arrow-down-small" type="button" :disabled="disabled" :aria-label="$t('Kies de eenheid')" @click="chooseUnit" />
        </template>
    </FloatInput>
</template>

<script lang="ts" setup>
import FloatInput from '#inputs/FloatInput.vue';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { computed, ref } from 'vue';

withDefaults(defineProps<{
    disabled?: boolean;
}>(), {
    disabled: false,
});

/**
 * A term is always stored in months. Whole years are shown in years.
 */
const months = defineModel<number>({ required: true });
const unit = ref<'months' | 'years'>(months.value % 12 === 0 ? 'years' : 'months');

const amount = computed({
    get: () => unit.value === 'years' ? months.value / 12 : months.value,
    set: (value: number | null) => {
        months.value = (value ?? 1) * (unit.value === 'years' ? 12 : 1);
    },
});

const suffix = computed(() => {
    if (unit.value === 'years') {
        return $t('jaar');
    }
    return amount.value === 1 ? $t('maand') : $t('maanden');
});

// Changing the unit keeps the number: 2 months becomes 2 years
function setUnit(value: 'months' | 'years') {
    const current = amount.value;
    unit.value = value;
    amount.value = current;
}

async function chooseUnit(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('Maanden'),
                selected: unit.value === 'months',
                action: () => setUnit('months'),
            }),
            new ContextMenuItem({
                name: $t('Jaar'),
                selected: unit.value === 'years',
                action: () => setUnit('years'),
            }),
        ],
    ]);
    await menu.show({ button: event.currentTarget as HTMLButtonElement });
}
</script>
