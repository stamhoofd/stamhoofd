<template>
    <STListItem class="st-checkbox-list-item" :class="{ 'smartphone-wrap': !!$slots.right }" :disabled="disabled">
        <template #left>
            <!-- STCheckbox only reads the text of an enclosing label, so name it after the text of the label below -->
            <STCheckbox :id="inputId" v-model="model" :disabled="disabled" :aria-label="description ? `${title} ${description}` : title" />
        </template>

        <label :for="inputId" class="text">
            <span class="style-title-list">{{ title }}</span>
            <span v-if="description" class="style-description-small">{{ description }}</span>
        </label>

        <template v-if="$slots.right" #right>
            <slot name="right" />
        </template>

        <template v-if="(model && $slots.default) || $slots.footer" #footer>
            <div v-if="model && $slots.default" class="checked-content">
                <slot />
            </div>
            <div v-if="$slots.footer" class="footer-content">
                <slot name="footer" />
            </div>
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import STListItem from '../layout/STListItem.vue';
import STCheckbox from './STCheckbox.vue';

const model = defineModel<boolean>({ default: false });

withDefaults(defineProps<{
    /** Already translated. Clicking it toggles the checkbox. */
    title: string;
    /** Short explanation below the title. */
    description?: string;
    /** Fades the row and blocks the checkbox. Also disable the controls you put in the slots. */
    disabled?: boolean;
}>(), {
    description: undefined,
    disabled: false,
});

defineSlots<{
    /** Only shown while the checkbox is on, below the text over the full width of the row. */
    default?(): any;
    /** Always shown, also while the checkbox is off, below the default slot. For example the current setting as read-only pills. */
    footer?(): any;
    /**
     * A control without a label, such as an STDropdown. On a phone it moves below the text at full width.
     * Only with this slot the row gets smartphone-wrap, which moves the bottom padding of the text to this slot.
     */
    right?(): any;
}>();

const inputId = useId();
</script>

<style lang="scss" scoped>
.st-checkbox-list-item {
    .text {
        display: block;
        cursor: pointer;

        > span {
            display: block;
        }
    }

    &.disabled .text {
        cursor: default;
    }

    .checked-content + .footer-content {
        margin-top: 15px;
    }
}
</style>
