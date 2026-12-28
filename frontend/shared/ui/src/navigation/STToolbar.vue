<template>
    <div ref="element" class="st-toolbar" :class="{ phone: isPhone, sticky: !behindKeyboard, 'dont-float': behindKeyboard, 'behind-keyboard': behindKeyboard }">
        <div :class="{ 'wrapped': wrapped, 'has-left': hasLeft }">
            <div ref="leftElement">
                <slot name="left" />
            </div>
            <div ref="rightElement">
                <slot name="right" />
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { onMounted, ref, useTemplateRef } from 'vue';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { useHideTabBar } from './useHideTabBar.ts';
import { useResizeObserver } from '#hooks/useResizeObserver.ts';

const props = defineProps<{
    /**
     * Keeps the toolbar at the bottom of the screen when the virtual keyboard opens, so the keyboard covers it instead of
     * pushing it up. The user finds it above the keyboard after scrolling to the end. Without a keyboard it looks the same.
     * In browsers on Android, which make the page shorter for the keyboard, it stays in view.
     * Only works as the last element inside the `main` of the view.
     */
    behindKeyboard?: boolean;
}>();

defineSlots<{
    /** The buttons, with the primary button last. */
    right?(): any;
    /**
     * Deprecated: do not put content next to the toolbar buttons in new views. It does not stay on the left: in full
     * views it shows to the right of the buttons, in modals and on phones to the left.
     * @deprecated
     */
    left?(): any;
}>();

useHideTabBar();
const isPhone = useIsPhone();

const element = useTemplateRef<HTMLElement>('element');
const leftElement = useTemplateRef<HTMLElement>('leftElement');
const rightElement = useTemplateRef<HTMLElement>('rightElement');
const wrapped = ref(false);
const hasLeft = ref(true);

onMounted(() => {
    updateSize();
});

useResizeObserver(rightElement, () => {
    updateSize();
});

useResizeObserver(leftElement, () => {
    updateSize();
});

// Set on main, which also needs it to keep a focused field above the toolbar
useResizeObserver(element, () => {
    if (props.behindKeyboard && element.value) {
        element.value.parentElement?.style.setProperty('--st-toolbar-height', `${element.value.offsetHeight}px`);
    }
});

function updateSize() {
    if (leftElement.value) {
        hasLeft.value = leftElement.value.children.length > 0 || !!leftElement.value.textContent?.trim();
    }

    // if rightElement height is wrapped, set wrapped to true
    if (rightElement.value) {
        const rect = rightElement.value.getBoundingClientRect();
        if (rect.height > 60) {
            // Never go back to false
            wrapped.value = true;
        }
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/scss/base/text-styles.scss';

// The .button and .loading-button rules below are for legacy button markup and LoadingButton in the slots, and so are
// the context selectors (.sheet, .modal, .st-view.small). Replace them with props or a context once the toolbars use
// STButton (STA-1905).

// Buttons (except text buttons) take up the full width of the toolbar when stacked
@mixin full-width-buttons {
    > .loading-button {
        max-width: none;

        .button:not(.text) {
            width: 100%;
        }
    }
}

// A single button fills the toolbar
@mixin single-full-width-button {
    grid-template-columns: 1fr;

    > div:first-child {
        display: none;
    }

    > div:last-child {
        @include full-width-buttons;

        > .button:not(.text), > .loading-button {
            flex-grow: 1;
        }
    }
}

@mixin stacked {
    > div:first-child {
        display: none;
    }

    display: grid;
    grid-template-columns: 1fr;

    flex-direction: column;
    align-items: stretch;
    justify-content: stretch;

    > div:last-child {
        flex-grow: 1;
        flex-direction: var(--st-toolbar-wrapped-direction);
        align-items: stretch;
        justify-content: stretch;

        > .button.text {
            margin: 0;
        }

        @include full-width-buttons;
    }
}

@mixin end-aligned {
    --st-toolbar-columns: 1fr auto;
    --st-toolbar-left-order: 0;
    --st-toolbar-left-align: left;
    --st-toolbar-direction: row;
    --st-toolbar-wrapped-direction: column;
    --st-toolbar-text-button-margin-left: 0px;
    --st-toolbar-text-button-margin-right: 13px;
}

.st-toolbar {
    margin: 0;
    margin-bottom: calc(-1 * var(--st-vertical-padding, 40px));
    margin-bottom: calc(-1 * var(--st-vertical-padding, 40px) - var(--st-safe-area-bottom, 0px));
    padding-top: var(--st-vertical-padding, 20px);
    bottom: 0;
    overflow: hidden;
    z-index: 100;
    //pointer-events: none; // fix browser bug not able to click through

    // Buttons align left, with the primary (last) button first. The left slot moves to the right.
    --st-toolbar-columns: auto 1fr;
    --st-toolbar-left-order: 1;
    --st-toolbar-left-align: right;
    --st-toolbar-direction: row-reverse;
    --st-toolbar-wrapped-direction: column-reverse;
    --st-toolbar-text-button-margin-left: 13px;
    --st-toolbar-text-button-margin-right: 0px;

    // Modals and mobile keep the buttons on the right, with the primary (last) button at the far right
    :where(.modal, .modal-full-height, .modal-dynamic-size, .popup, .sheet, .positionable-sheet) & {
        @include end-aligned;
    }

    // Only in sheets: the width of a container does not depend on its content, so the view sets its own (minimum) width
    .sheet & {
        container: st-toolbar / inline-size;
    }

    // Phones are detected by device, because they are wider than 600px in landscape or when unfolded
    &.phone {
        @include end-aligned;
    }

    @media (max-width: 600px) {
        @include end-aligned;
    }

    // If embedded inside of a box: add negative margins around
    .box > & {
        margin-left: calc(-1 * var(--st-horizontal-padding, 20px));
        margin-right: calc(-1 * var(--st-horizontal-padding, 20px));
    }

    &.behind-keyboard {
        // The keyboard does not change the position, only how far the content scrolls: nothing jumps when it opens or
        // closes. `top` moves the toolbar down to the bottom when there is little content, except in a centered view,
        // where it follows the content.
        position: sticky;
        top: calc((100% - var(--st-toolbar-height, 100%)) * var(--st-view-toolbar-main-grow, 1));
        margin: 15px calc(-1 * var(--st-toolbar-padding-right)) var(--st-toolbar-keyboard) calc(-1 * var(--st-toolbar-padding-left));
        padding: 0;
        transition: margin-bottom var(--st-toolbar-keyboard-duration);

        > div {
            padding-left: var(--st-toolbar-padding-left);
            padding-right: var(--st-toolbar-padding-right);
            padding-bottom: calc(var(--st-toolbar-safe-area-bottom) + 10px);
            border-top-color: var(--st-view-toolbar-border-color, #{$color-border-lighter});

            @supports (animation-timeline: scroll()) {
                animation-name: var(--st-view-toolbar-border-animation, none);
                animation-duration: auto;
                animation-timing-function: linear;
                animation-fill-mode: both;
                animation-timeline: --st-view-main;
            }
        }
    }

    > div {
        padding: 8px var(--st-horizontal-padding, 40px);
        --default-footer-padding: 10px;

        padding-bottom: calc(var(--st-safe-area-bottom, 0px) + 10px);
        background: $color-current-background;
        border-top: $border-width-thin solid $color-border-lighter;
        display: grid;
        grid-template-columns: var(--st-toolbar-columns);

        > div:first-child {
            @extend %style-description;
            min-width: 0;
            order: var(--st-toolbar-left-order);
            text-align: var(--st-toolbar-left-align);

            // Align this item vertically centered in the grid container
            align-self: center;
        }

        > div:last-child {
            display: flex;
            flex-direction: var(--st-toolbar-direction);
            align-items: stretch;
            min-width: 0;
            gap: 7px;
            row-gap: 7px; // When wrapping, leave some margin
            flex-wrap: wrap;
            justify-content: flex-end;

            // Text buttons have no padding and a fixed height: center them and keep them away from the next button
            > .button.text {
                align-self: center;
                margin-left: var(--st-toolbar-text-button-margin-left);
                margin-right: var(--st-toolbar-text-button-margin-right);

                &:last-child {
                    margin: 0;
                }
            }
        }

        &.wrapped {
            @include stacked;
        }

        @media (max-width: 600px) {
            // On phones, multiple buttons are always placed below each other
            &:has(> div:last-child > :nth-child(2)) {
                @include stacked;
            }

            // A single button fills the toolbar when there is nothing on the left
            &:not(.has-left) {
                @include single-full-width-button;
            }
        }

        // Same in small views and in sheets that are not wide, but only for a single button
        &:not(.has-left):not(:has(> div:last-child > :nth-child(2))) {
            .sheet & {
                @container st-toolbar (max-width: 600px) {
                    @include single-full-width-button;
                }
            }

            :where(.st-view.small, .st-view:has(> main.small)) > &, :where(.st-view.small > main, .st-view > main.small) > & {
                @include single-full-width-button;
            }
        }

        @media (max-width: 350px) {
            @include stacked;
        }
    }
}

// The toolbar follows the keyboard down when it closes (st-view.scss), and the content moves down together with it. When it
// opens there has to be room to scroll at once.
main:has(~ .st-toolbar.sticky) {
    transition: padding-bottom calc(0.2s * (1 - var(--keyboard-open, 0)));
}

// Two classes, to go before the padding of main in st-view.scss
main:has(> .st-toolbar.behind-keyboard.dont-float) {
    // The part of the view that only the keyboard covers. A popup counts the keyboard as its safe area and passes this part
    // separately.
    --st-toolbar-keyboard: var(--st-keyboard-overlap, max(0px, calc(var(--keyboard-height, 0px) - max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px)))));
    --st-toolbar-safe-area-bottom: calc(max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px), var(--keyboard-height, 0px)) - var(--st-toolbar-keyboard));
    // Follows the keyboard down when it closes. When it opens there has to be room to scroll at once.
    --st-toolbar-keyboard-duration: calc(0.25s * (1 - var(--keyboard-open, 0)));
    // Same as the padding of main in st-view.scss. Resolved here, as main resets the safe area for its content.
    --st-toolbar-padding-left: max(var(--st-view-center-padding, 0px), var(--st-horizontal-padding, 40px), var(--st-safe-area-left, 0px));
    --st-toolbar-padding-right: max(var(--st-view-center-padding, 0px), var(--st-horizontal-padding, 40px), var(--st-safe-area-right, 0px));

    position: relative !important;
    padding-bottom: 0;
    scroll-padding-bottom: max(var(--st-toolbar-height, 0px), calc(var(--st-toolbar-keyboard) + var(--st-toolbar-safe-area-bottom)));

    // With little content, there is also room to scroll the toolbar above the keyboard
    &::after {
        content: '';
        position: absolute;
        top: 100%;
        left: 0;
        width: 1px;
        height: var(--st-toolbar-keyboard);
        pointer-events: none;
        transition: height var(--st-toolbar-keyboard-duration);
    }
}
</style>
