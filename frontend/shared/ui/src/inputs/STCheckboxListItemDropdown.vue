<template>
    <STCheckboxListItem v-model="model" :title="title" :description="description" :disabled="disabled" :class="{ 'smartphone-wrap': model }">
        <template v-if="model" #right>
            <STDropdown v-model="choice" :label="dropdownLabel" :disabled="disabled" :size="isMobile ? 'large' : 'small'">
                <option v-for="(option, index) of options" :key="index" :value="option.value">
                    {{ option.label }}
                </option>
            </STDropdown>
        </template>
        <template v-if="$slots.default" #default>
            <slot />
        </template>
        <template v-if="$slots.footer" #footer>
            <slot name="footer" />
        </template>
    </STCheckboxListItem>
</template>

<script setup lang="ts" generic="T">
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import STCheckboxListItem from './STCheckboxListItem.vue';
import STDropdown from './STDropdown.vue';

// The row gets smartphone-wrap (dropdown below the text on a phone) only while the dropdown shows,
// because smartphone-wrap moves the bottom padding of the text to the right slot.

// On desktop the dropdown is small, like other controls in the right slot of a row.
// On a phone it gets the height of the large pills of STConditionList below it. It uses the same useIsMobile() check as
// STConditionList, not the 450 px breakpoint of smartphone-wrap: between 451 and 550 px, or on a phone in landscape,
// it stays next to the text at 40 px, like the large pills below it.
const isMobile = useIsMobile();

/** Whether the checkbox is on. The dropdown only shows while it is. */
const model = defineModel<boolean>({ default: false });
/** The value of the chosen option. */
const choice = defineModel<T>('choice', { required: true });

withDefaults(defineProps<{
    /** Already translated. Clicking it toggles the checkbox. */
    title: string;
    /** Short explanation below the title. */
    description?: string;
    /** Accessible name of the dropdown, which has no visible label. Already translated. */
    dropdownLabel: string;
    /** The choices of the dropdown, with already translated labels. */
    options: { value: T; label: string }[];
    /** Fades the row and blocks the checkbox and the dropdown. */
    disabled?: boolean;
}>(), {
    description: undefined,
    disabled: false,
});

defineSlots<{
    /** Only shown while the checkbox is on, below the text and the dropdown. */
    default?(): any;
    /** Always shown, also while the checkbox is off. */
    footer?(): any;
}>();
</script>
