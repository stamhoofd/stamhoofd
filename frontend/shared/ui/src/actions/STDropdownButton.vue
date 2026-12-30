<template>
    <STButton variant="text" :icon="icon" :disabled="disabled" :label="label" aria-haspopup="listbox" @click="emit('click', $event)">
        <template v-if="text" #default>
            {{ text }}
        </template>
        <template #suffix>
            <span class="suffix" :data-after-icon="text ? undefined : ''" :data-loading="loading ? '' : undefined">
                <STSpinner v-if="loading" size="small" />
                <STIcon v-else name="arrow-down-small" size="small" />
            </span>
        </template>
    </STButton>
</template>

<script lang="ts" setup>
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';
import STButton from './STButton.vue';

withDefaults(defineProps<{
    /** Name of the choice with the chosen option, for screen readers, such as “Periode: 7 dagen”. Contains the `text`, so voice control finds the button. */
    label: string;
    /** The chosen option. Without it, only the icon and the arrow show. */
    text?: string;
    icon?: string;
    disabled?: boolean;
    /** Shows a spinner instead of the arrow. The button keeps working, to choose something else. */
    loading?: boolean;
}>(), {
    text: undefined,
    icon: undefined,
    disabled: false,
    loading: false,
});

const emit = defineEmits<{
    /** Open the menu with the options, for example with `usePositionableSheet()`. */
    click: [event: MouseEvent];
}>();
</script>

<style lang="scss" scoped>
.suffix {
    display: flex;
    align-items: center;
    height: 100%;
    // The arrow is smaller than its icon
    margin: 0 -5px 0 1px;

    // The icon keeps the margin it has before a text
    &[data-after-icon] {
        margin-left: -7px;
    }

    // The spinner has no space around it like the arrow. Takes as much room as the arrow, so the buttons do not move when it is loaded
    &[data-loading] {
        --st-spinner-color: currentColor;
        margin: 0 -5px 0 3px;
    }
}
</style>
