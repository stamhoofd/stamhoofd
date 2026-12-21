<template>
    <div class="st-bottom-sheet" :style="viewportStyle">
        <div ref="backdrop" class="backdrop" :style="backdropStyle" data-testid="bottom-sheet-backdrop" @click="emit('close')" />
        <div
            ref="surface"
            class="surface"
            role="dialog"
            aria-modal="true"
            :aria-label="label"
            :style="surfaceStyle"
        >
            <div class="content">
                <slot />
            </div>
            <STSheetHandle ref="handle" />
        </div>
    </div>
</template>

<script setup lang="ts">
import STSheetHandle from './STSheetHandle.vue';
import { useElementSize } from '#hooks/useElementSize.ts';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { Ref } from 'vue';
import { computed, inject, provide, unref, useTemplateRef } from 'vue';

const props = withDefaults(defineProps<{
    /**
     * How far the sheet is pushed down from where it rests, in pixels. A negative value pulls it up. For a sheet that
     * does not move, such as a preview. `BottomSheet.vue` leaves it out: it moves the sheet through the exposed `surface`
     * and `backdrop` elements, so the sheet does not render again in every frame of a drag or animation.
     */
    offset?: number;
    /**
     * The screen in pixels: its height (the layout viewport), how far iOS scrolled the page up to show a focused field
     * (`top`) and the part at the bottom the virtual keyboard covers (`bottom`). The sheet stays in place on the screen
     * and runs on below the keyboard. Its content gets the part the keyboard covers as `--keyboard-height`, which views
     * pad like a bottom safe area. Without it, the sheet uses `--vh` and the `--keyboard-height` of the app.
     */
    viewport?: { height: number; top: number; bottom: number } | null;
    /** Name of the dialog for screen readers, e.g. the title of the content. */
    label?: string;
}>(), {
    offset: undefined,
    viewport: null,
    label: undefined,
});

defineSlots<{
    /**
     * The content of the sheet. It scrolls when it is higher than the sheet. Views inside it are as high as their content.
     * The handle lies over the top of the content, which gets its height as `--st-safe-area-top`: a view pads it like
     * the safe area of a screen, so its navigation bar continues below the handle. The content also pads the bottom
     * itself, with `max(var(--st-safe-area-bottom), var(--keyboard-height))` like views do. A sheet shorter than the
     * screen grows by that padding when the keyboard opens, so its last field can still scroll above the keyboard; a
     * sheet at its full height does not move.
     */
    default(): any;
}>();

const emit = defineEmits<{
    /** A tap on the backdrop next to the sheet. */
    close: [];
}>();

const surface = useTemplateRef('surface');
const backdrop = useTemplateRef('backdrop');
const handle = useTemplateRef('handle');

// Like a popup, a view in the sheet does not show the top bar of the app (such as the organization switcher) in its
// navigation bar. That bar would cover the top of the sheet.
const inheritedComponents = inject('reactive_components', undefined) as Ref<Map<string, ComponentWithProperties | null> | undefined> | undefined;
provide('reactive_components', computed(() => {
    const components = new Map(unref(inheritedComponents));
    components.set('tabbar-replacement', null);
    return components;
}));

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

// Without an offset, the element styles stay unbound: a render of the sheet never undoes what BottomSheet.vue wrote
const surfaceStyle = computed(() => props.offset === undefined ? undefined : { transform: `translate3d(0, ${props.offset}px, 0)` });

const backdropStyle = computed(() => {
    if (props.offset === undefined) {
        return undefined;
    }
    if (props.offset <= 0 || height.value <= 0) {
        return { opacity: 1 };
    }
    return { opacity: Math.max(0, 1 - props.offset / height.value) };
});

defineExpose({
    /** The element that moves. Drag logic measures its height when a touch starts. */
    surface,
    /** The backdrop next to the sheet, which fades out while the sheet moves down. */
    backdrop,
    /** The drag handle. A mouse or pen drags the sheet by it. */
    handle: computed(() => handle.value?.element ?? null),
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-bottom-sheet {
    // The part of the sheet the virtual keyboard covers. The sheet moves down as far as iOS scrolled the page up
    // (viewport top), so the keyboard covers that part too. The native apps only report the keyboard in
    // --keyboard-height, which ViewportHelper and env(keyboard-inset-height) also set on the web. ViewportHelper
    // measures it from the top of the page, which can include the part iOS scrolled away.
    --st-bottom-sheet-keyboard: max(
        calc(var(--st-bottom-sheet-viewport-top, 0px) + var(--st-bottom-sheet-viewport-bottom, 0px)),
        calc(var(--keyboard-height, 0px) - var(--st-bottom-sheet-viewport-top, 0px))
    );

    // Covers the whole screen and stays in place on it when the keyboard opens: it runs on below the keyboard, and
    // moves down as far as iOS scrolls the page up to show a focused field.
    position: fixed;
    left: 0;
    right: 0;
    top: var(--st-bottom-sheet-viewport-top, 0px);
    bottom: calc(-1 * var(--st-bottom-sheet-viewport-top, 0px));
    overflow: hidden;
    overflow: clip;

    // Fixed space above the sheet, below the top safe area. Resolved here, before the sheet resets the safe area.
    --st-bottom-sheet-space-top: calc(var(--st-safe-area-top, 0px) + 40px);
    --st-bottom-sheet-handle-band: 20px;
    --st-bottom-sheet-max-height: calc(100% - var(--st-bottom-sheet-space-top));
    // Height the content can use: the screen minus the space above. The handle band lies over the content, which pads
    // the bottom safe area and the keyboard itself. The height of the screen comes from the viewport prop: without
    // dvh, --vh leaves out the keyboard.
    --st-bottom-sheet-content-max-height: calc(
        var(--st-bottom-sheet-viewport-height, calc(var(--vh, 1vh) * 100)) - var(--st-bottom-sheet-space-top)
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

        // The sheet does not reach the top of the screen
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

        // The handle lies over the top of the content, in the part the content pads as its top safe area. So the
        // navigation bar of a view continues below it. Touches on it always move the sheet, never the page.
        > .handle-band {
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            z-index: 1;
        }

        > .content {
            flex: 1 1 auto;
            min-height: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            // A navigation bar at the top of the content follows the rounded corners
            border-radius: inherit;
            // Keeps the z-index of views inside it (such as a view sliding in) below the handle
            isolation: isolate;
            --st-safe-area-top: var(--st-bottom-sheet-handle-band);
            // The keyboard is a bottom safe area: views pad it at the end of what they scroll, so everything can scroll
            // above the keyboard while the sheet stays in place
            --keyboard-height: var(--st-bottom-sheet-keyboard);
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

            // A navigation bar without buttons only shows the title once the view scrolls, so the title of the view
            // starts right below the handle instead of below an empty bar. The background of that bar then lies over
            // the title, so it lets taps through to buttons next to the title.
            :deep(.st-navigation-bar-container.collapsed + main) {
                --st-navigation-bar-correction: var(--current-view-safe-area-top, 0px);
            }

            :deep(.st-navigation-bar-container.collapsed > .st-navigation-bar-background) {
                pointer-events: none;
            }
        }
    }
}
</style>
