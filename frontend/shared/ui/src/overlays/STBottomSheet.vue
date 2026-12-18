<template>
    <div class="st-bottom-sheet" :style="viewportStyle">
        <div class="backdrop" :style="{ opacity: backdropOpacity }" data-testid="bottom-sheet-backdrop" @click="emit('close')" />
        <div
            ref="surface"
            class="surface"
            role="dialog"
            aria-modal="true"
            :aria-label="label"
            :style="{ transform: `translate3d(0, ${offset}px, 0)` }"
        >
            <div class="handle-band" aria-hidden="true">
                <div class="handle" />
            </div>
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
    /**
     * The screen in pixels: its height (the layout viewport), and the parts at the top and bottom that the sheet stays
     * out of, such as the virtual keyboard or the part of the page iOS scrolled away to show a field. The sheet and its
     * content shrink to fit. Without it, the sheet uses `--vh` and the `--keyboard-height` of the app.
     */
    viewport?: { height: number; top: number; bottom: number } | null;
    /** Name of the dialog for screen readers, e.g. the title of the content. */
    label?: string;
}>(), {
    offset: 0,
    viewport: null,
    label: undefined,
});

defineSlots<{
    /** The content of the sheet. It scrolls when it is higher than the sheet. Views inside it are as high as their content. */
    default(): any;
}>();

const emit = defineEmits<{
    /** A tap on the backdrop next to the sheet. */
    close: [];
}>();

const surface = useTemplateRef('surface');

// Measured by a ResizeObserver when the sheet changes size, not when the offset changes
const { height } = useElementSize(surface);

const viewportStyle = computed(() => {
    if (!props.viewport || props.viewport.height <= 0) {
        return {};
    }
    return {
        '--st-bottom-sheet-viewport-height': `${props.viewport.height}px`,
        '--st-bottom-sheet-viewport-top': `${props.viewport.top}px`,
        '--st-bottom-sheet-viewport-bottom': `${props.viewport.bottom}px`,
    };
});

const backdropOpacity = computed(() => {
    if (props.offset <= 0 || height.value <= 0) {
        return 1;
    }
    return Math.max(0, 1 - props.offset / height.value);
});

defineExpose({
    /** The element that moves with `offset`. Drag logic measures its height when a touch starts. */
    surface,
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-bottom-sheet {
    // The part of the screen the virtual keyboard covers. The native apps only report it in --keyboard-height, which
    // ViewportHelper and env(keyboard-inset-height) also set on the web, measured from the top of the screen.
    --st-bottom-sheet-keyboard: max(
        var(--st-bottom-sheet-viewport-bottom, 0px),
        calc(var(--keyboard-height, 0px) - var(--st-bottom-sheet-viewport-top, 0px))
    );

    // Covers the visible part of the screen: above the virtual keyboard
    position: fixed;
    left: 0;
    right: 0;
    top: var(--st-bottom-sheet-viewport-top, 0px);
    bottom: var(--st-bottom-sheet-keyboard);
    overflow: hidden;
    overflow: clip;

    // Fixed space above the sheet, below the top safe area. Resolved here, before the sheet resets the safe area.
    --st-bottom-sheet-space-top: max(
        40px,
        calc(var(--st-safe-area-top, 0px) + 40px - var(--st-bottom-sheet-viewport-top, 0px))
    );
    --st-bottom-sheet-handle-band: 20px;
    // The keyboard covers the bottom safe area
    --st-bottom-sheet-safe-area-bottom: max(
        0px,
        calc(var(--st-safe-area-bottom, 0px) - var(--st-bottom-sheet-keyboard))
    );
    --st-bottom-sheet-max-height: calc(100% - var(--st-bottom-sheet-space-top));
    // Height the content can use: the visible part of the screen minus the space above, the handle band and the
    // bottom safe area. The height of the screen comes from the viewport prop: without dvh, --vh already leaves out
    // the keyboard.
    --st-bottom-sheet-content-max-height: calc(
        var(--st-bottom-sheet-viewport-height, calc(var(--vh, 1vh) * 100)) - var(--st-bottom-sheet-viewport-top, 0px) -
            var(--st-bottom-sheet-keyboard) - var(--st-bottom-sheet-space-top) - var(--st-bottom-sheet-handle-band) -
            var(--st-bottom-sheet-safe-area-bottom)
    );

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
        max-height: var(--st-bottom-sheet-max-height);

        background: $color-background-lighter;
        --color-current-background: #{$color-background-lighter};
        --color-current-background-shade: #{$color-background-lighter-shade};
        --color-current-background-shade-darker: #{$color-background-lighter-shade-darker};

        border-radius: $border-radius-modals $border-radius-modals 0 0;
        box-shadow: 0 -10px 30px rgba(black, 0.12);
        will-change: transform;

        // The sheet does not reach the top of the screen. Its content pads the bottom safe area itself.
        --st-safe-area-top: 0px;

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

        // The handle has its own band, so it never lies over the scrolling content.
        // Touches on it always move the sheet, never the page.
        > .handle-band {
            flex: 0 0 auto;
            height: var(--st-bottom-sheet-handle-band);
            box-sizing: border-box;
            padding-top: 7px;
            touch-action: none;

            > .handle {
                width: 36px;
                height: 5px;
                margin: 0 auto;
                border-radius: 3px;
                background: $color-gray-3;
            }
        }

        > .content {
            flex: 1 1 auto;
            min-height: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            padding-bottom: var(--st-bottom-sheet-safe-area-bottom);
            --st-safe-area-bottom: 0px;
            // The sheet already stays above the keyboard: views inside it should not make room for it again
            --keyboard-height: 0px;
            --bottom-padding: 0px;
            // Views size themselves with --vh: they get the height the sheet has room for
            --vh: calc(var(--st-bottom-sheet-content-max-height) / 100);

            // A view in the sheet is as high as its content, up to the room the sheet has, like in a sheet on
            // desktop (.modal-dynamic-size in @stamhoofd/scss). Its main element scrolls.
            :deep(.st-view:not(.st-view .st-view)) {
                height: auto;
                min-height: 0;
                max-height: calc(var(--vh) * 100);
                contain: content;
            }
        }
    }
}
</style>
