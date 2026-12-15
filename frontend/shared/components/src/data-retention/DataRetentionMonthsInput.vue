<template>
    <FloatInput v-model="amount" :min="1" :disabled="disabled" :suffix="suffix" :fraction-digits="0" :round-fraction-digits="0" :required="required" :placeholder="placeholder">
        <template #right>
            <button class="button icon arrow-down-small" type="button" :disabled="disabled" :aria-label="$t('Kies de eenheid')" @click="chooseUnit" />
        </template>
    </FloatInput>
</template>

<script lang="ts" setup>
import FloatInput from '#inputs/FloatInput.vue';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { computed, ref } from 'vue';

const props = withDefaults(defineProps<{
    disabled?: boolean;
    /**
     * Without required, the input can be empty (null), e.g. for an optional second term.
     */
    required?: boolean;
    placeholder?: string;
}>(), {
    disabled: false,
    required: true,
    placeholder: '',
});

/**
 * A term is always stored in months. Whole years are shown in years.
 */
const months = defineModel<number | null>({ required: true });
const unit = ref<'months' | 'years'>((months.value ?? 12) % 12 === 0 ? 'years' : 'months');

const amount = computed({
    get: () => {
        if (months.value === null) {
            return null;
        }
        return unit.value === 'years' ? months.value / 12 : months.value;
    },
    set: (value: number | null) => {
        if (value === null && !props.required) {
            months.value = null;
            return;
        }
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
