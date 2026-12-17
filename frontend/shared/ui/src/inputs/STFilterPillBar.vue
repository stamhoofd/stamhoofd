<template>
    <div class="st-filter-pill-bar" role="group" :aria-label="label">
        <slot />
        <STButton variant="icon" icon="plus" size="small" :label="addLabel" @click="emit('add', $event)" />
        <span class="clear">
            <STButton variant="text" @click="emit('clear', $event)">
                {{ clearLabel }}
            </STButton>
        </span>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import STButton from '../actions/STButton.vue';

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
    /** “Wissen” was clicked: remove every filter. */
    clear: [event: MouseEvent];
}>();

defineSlots<{
    /** One STFilterPill per active filter. */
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

.clear {
    display: flex;
    margin-left: auto;
}
</style>
