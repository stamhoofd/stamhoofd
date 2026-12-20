<template>
    <div ref="element" class="handle-band" aria-hidden="true">
        <div class="handle" data-testid="sheet-handle" />
    </div>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';

const element = useTemplateRef('element');
defineExpose({ element });
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.handle-band {
    height: var(--st-bottom-sheet-handle-band, 20px);
    flex: none;
    box-sizing: border-box;
    padding-top: 7px;
    touch-action: none;
    user-select: none;
    cursor: grab;

    &:active {
        cursor: grabbing;
    }

    > .handle {
        width: 36px;
        height: 5px;
        margin: 0 auto;
        border-radius: 3px;
        background: $color-gray-3;
    }
}
</style>
