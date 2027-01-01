<template>
    <div class="st-filter-pill-bar" :data-readonly="readonly ? '' : undefined" :role="readonly ? undefined : 'group'" :aria-label="readonly ? undefined : label">
        <slot />
        <template v-if="!readonly">
            <span class="actions">
                <span class="add">
                    <STButton variant="icon" icon="plus" size="small" :label="addLabel" @click="emit('add', $event)" />
                </span>
                <span v-if="clearable" class="clear">
                    <STButton variant="text" @click="emit('clear', $event)">
                        {{ clearLabel }}
                    </STButton>
                </span>
            </span>
        </template>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import STButton from '../actions/STButton.vue';

withDefaults(defineProps<{
    /** Only shows the pills, without + and Wissen: for read-only pills in a list, grouped in STFilterPillBarSections. */
    readonly?: boolean;
    /** Shows “Wissen” after +. Without it, every filter is removed with its own ×. */
    clearable?: boolean;
}>(), {
    readonly: false,
    clearable: true,
});

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
    /** “Wissen” was clicked: remove every filter. */
    clear: [event: MouseEvent];
}>();

defineSlots<{
    /** One STFilterPill per active filter. A read-only bar holds STFilterPillBarSections instead. */
    default?(): any;
}>();

const $t = useTranslate();
const label = $t('%aF6');
const addLabel = $t('%aFk');
const clearLabel = $t('%fE');
</script>

<style lang="scss" scoped>
// Pills wrap to the next line. The add button follows the last pill, “Wissen” sits at the end of the last line.
// The two buttons wrap together, so “Wissen” never ends up alone on a line.
.st-filter-pill-bar {
    --st-filter-pill-bar-gap: 6px;
    --st-filter-pill-bar-line-gap: 8px;
    --st-filter-pill-bar-section-gap: 16px;

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--st-filter-pill-bar-line-gap) var(--st-filter-pill-bar-gap);
    min-width: 0;

    // The sections of a read-only bar stand further apart than the pills inside a section
    &[data-readonly] {
        column-gap: var(--st-filter-pill-bar-section-gap);
    }
}

// Fills the rest of the last line, so “Wissen” is at its end
.actions {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
}

// The buttons are taller than a pill and have a 10 px touch area around them. The wrappers keep the line
// as high as a pill and leave room so a tap never lands on the remove button of the last pill or on the other button.
.add,
.clear {
    display: flex;
    align-items: center;
    height: 28px;
}

.add {
    margin-left: 4px;
}

.clear {
    margin-left: auto;
    padding-left: 14px;
}
</style>
