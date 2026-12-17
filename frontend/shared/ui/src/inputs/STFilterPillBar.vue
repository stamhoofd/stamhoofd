<template>
    <div class="st-filter-pill-bar" :role="readonly ? undefined : 'group'" :aria-label="readonly ? undefined : label">
        <slot />
        <template v-if="!readonly">
            <span class="add">
                <STButton variant="icon" icon="plus" size="small" :label="addLabel" @click="emit('add', $event)" />
            </span>
            <span class="clear">
                <STButton variant="text" @click="emit('clear', $event)">
                    {{ clearLabel }}
                </STButton>
            </span>
        </template>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import STButton from '../actions/STButton.vue';

withDefaults(defineProps<{
    /** Only shows the pills, without + and Wissen: for read-only pills in a list. */
    readonly?: boolean;
}>(), {
    readonly: false,
});

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
    /** “Wissen” was clicked: remove every filter. */
    clear: [event: MouseEvent];
}>();

defineSlots<{
    /** One STFilterPill per active filter. A read-only bar can also hold gray text between the pills (STListItemDetail). */
    default?(): any;
}>();

const $t = useTranslate();
const label = $t('Actieve filters');
const addLabel = $t('Filter toevoegen');
const clearLabel = $t('%fE');
</script>

<style lang="scss" scoped>
// Pills wrap to the next line. The add button follows the last pill, “Wissen” sits at the end of the last line.
.st-filter-pill-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 6px;
    min-width: 0;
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
