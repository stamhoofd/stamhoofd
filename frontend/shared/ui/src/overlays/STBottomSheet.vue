<template>
    <div class="st-bottom-sheet">
        <div class="backdrop" :style="{ opacity: backdropOpacity }" data-testid="bottom-sheet-backdrop" @click="emit('close')" />
        <div
            ref="surface"
            class="surface"
            role="dialog"
            aria-modal="true"
            :aria-label="label"
            :style="{ transform: `translate3d(0, ${offset}px, 0)` }"
        >
            <div class="handle" aria-hidden="true" />
            <div class="content">
                <slot />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useElementSize } from '#hooks/useElementSize.ts';
import { computed, useTemplateRef } from 'vue';

const props = withDefaults(defineProps<{
    /**
     * How far the sheet is pushed down from where it rests, in pixels. A negative value pulls it up.
     * Only changes the transform of the sheet and the opacity of the backdrop, so it can change every frame while dragging.
     */
    offset?: number;
    /** Name of the dialog for screen readers, e.g. the title of the content. */
    label: string;
}>(), {
    offset: 0,
});

defineSlots<{
    /** The content of the sheet. It scrolls when it is higher than the sheet. */
    default(): any;
}>();

const emit = defineEmits<{
    /** A tap on the backdrop next to the sheet. */
    close: [];
}>();

const surface = useTemplateRef('surface');

// Measured by a ResizeObserver when the sheet changes size, not when the offset changes
const { height } = useElementSize(surface);

const backdropOpacity = computed(() => {
    if (props.offset <= 0 || height.value <= 0) {
        return 1;
    }
    return Math.max(0, 1 - props.offset / height.value);
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-bottom-sheet {
    position: fixed;
    inset: 0;
    overflow: hidden;
    overflow: clip;

    > .backdrop {
        position: absolute;
        inset: 0;
        background: rgba(black, 0.25);
        touch-action: none;
        will-change: opacity;
    }

    > .surface {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        display: flex;
        flex-direction: column;
        // Leaves a quarter of the screen free above the sheet
        max-height: 75%;

        background: $color-background-lighter;
        --color-current-background: #{$color-background-lighter};
        --color-current-background-shade: #{$color-background-lighter-shade};
        --color-current-background-shade-darker: #{$color-background-lighter-shade-darker};

        border-radius: $border-radius-modals $border-radius-modals 0 0;
        box-shadow: 0 -10px 30px rgba(black, 0.12);
        will-change: transform;

        // The sheet does not reach the top of the screen. Its content pads the bottom safe area itself.
        --st-safe-area-top: 0px;
        --st-bottom-sheet-safe-area-bottom: var(--st-safe-area-bottom, 0px);

        // Fills the gap below the sheet when it is pulled up (negative offset)
        &::after {
            content: '';
            position: absolute;
            top: 100%;
            left: 0;
            right: 0;
            height: 100vh;
            background: inherit;
        }

        > .handle {
            position: absolute;
            z-index: 1;
            top: 7px;
            left: 50%;
            width: 36px;
            height: 5px;
            margin-left: -18px;
            border-radius: 3px;
            background: $color-gray-3;
            pointer-events: none;
        }

        > .content {
            flex: 1 1 auto;
            min-height: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            border-radius: inherit;
            padding-bottom: var(--st-bottom-sheet-safe-area-bottom);
            --st-safe-area-bottom: 0px;
        }
    }
}
</style>
