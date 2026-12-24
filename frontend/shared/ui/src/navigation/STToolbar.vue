<template>
    <div class="st-toolbar sticky" :class="{ phone: isPhone, floating, ios: isIOS, android: isAndroid }">
        <div :class="{ 'wrapped': wrapped && !floating, 'has-left': hasLeft }">
            <div ref="leftElement">
                <slot name="left" />
            </div>
            <div ref="rightElement">
                <FloatingButtons v-if="floating" :nodes="slots.right?.() ?? []" />
                <slot v-else name="right" />
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import type { FunctionalComponent, VNode } from 'vue';
import { Comment, Fragment, h, onMounted, ref, Text, useTemplateRef } from 'vue';
import { useIsAndroid, useIsIOS, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { useHideTabBar } from './useHideTabBar.ts';
import { useResizeObserver } from '#hooks/useResizeObserver.ts';

const slots = defineSlots<{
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
const isIOS = useIsIOS();
const isAndroid = useIsAndroid();

// On iOS and Android the buttons float above the content, without a bar behind them
const floating = isIOS || isAndroid;

/** The buttons in a slot, without the fragments of v-if and v-for, comments and whitespace around them. */
function flattenButtons(nodes: VNode[]): VNode[] {
    return nodes.flatMap((node) => {
        if (node.type === Fragment) {
            return Array.isArray(node.children) ? flattenButtons(node.children as VNode[]) : [];
        }
        if (node.type === Comment || (node.type === Text && !String(node.children).trim())) {
            return [];
        }
        return [node];
    });
}

// The last button is the main action and floats on its own. The buttons before it share one group.
// The parent passes the slot content, so the buttons follow every update of the toolbar.
const FloatingButtons: FunctionalComponent<{ nodes: VNode[] }> = (props) => {
    const buttons = flattenButtons(props.nodes);
    const main = buttons.pop();
    return [
        buttons.length ? h('div', { class: 'st-toolbar-secondary' }, buttons) : null,
        main,
    ];
};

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
@use '@stamhoofd/scss/base/glass.scss' as *;

// The .button and .loading-button rules below are for legacy button markup and LoadingButton in the slots, and so are
// the context selectors (.sheet, .modal, .st-view.small). Replace them with props or a context once the toolbars use
// STButton (STA-1905).

@mixin center {
    > div:first-child {
        display: none;
    }

    > div .button, > div .loading-button {
        margin-left: 0;
        margin-right: 0;
        margin-top: 10px;

        &:first-child {
            margin-top: 0;
        }
    }

    > div:last-child {
        max-width: 400px;
        margin: 0 auto;
        width: 100%;

        &> .button {
            width: 100%;
            box-sizing: border-box;
        }
    }
}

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

    &.center:where(:not(.floating)) {
        > div {
            @include center;
        }
    }

    // :where keeps the specificity, so the rules of a view for its toolbar still win
    &:where(:not(.floating)) > div {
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

        // Same in sheets and small views, but only for a single button
        &:not(.has-left):not(:has(> div:last-child > :nth-child(2))) {
            .sheet &, :where(.st-view.small, .st-view:has(> main.small)) > & {
                @include single-full-width-button;
            }
        }

        @media (max-width: 350px) {
            @include stacked;
        }
    }
}

// The same shadow for everything that floats on Android (elevation level 3 of Material 3)
@mixin android-elevation {
    box-shadow:
        0 1px 2px 0 rgba(0, 0, 0, 0.2),
        0 3px 8px 1px rgba(0, 0, 0, 0.12);
}

// iOS and Android: the buttons float above the content. A view (st-view.scss) lays the toolbar over the end of its
// main element, and keeps room for it there.
.st-toolbar.floating {
    // Only the buttons catch clicks: the content below the toolbar stays reachable
    pointer-events: none;
    overflow: visible;
    padding-top: 0;

    // The same height in every view, so main knows how much room to keep (see st-view.scss)
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    min-height: calc(88px + var(--st-safe-area-bottom, 0px));

    > div {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 var(--st-horizontal-padding, 40px) calc(var(--st-safe-area-bottom, 0px) + 16px);

        // The deprecated left slot: a pill before the buttons
        > div:first-child {
            @extend %style-description;
            display: none;
            flex-shrink: 1;
            min-width: 0;
            align-items: center;
            padding: 0 16px;
            pointer-events: auto;
        }

        &.has-left > div:first-child {
            display: flex;
        }

        > div:last-child {
            display: flex;
            flex-grow: 1;
            align-items: center;
            justify-content: flex-end;
            gap: 8px;
            min-width: 0;
        }
    }

    .st-toolbar-secondary {
        display: flex;
        align-items: center;
        min-width: 0;
        pointer-events: auto;
    }

    // No empty group when all its buttons are hidden on small phones
    @media (max-width: 550px) {
        .st-toolbar-secondary:not(:has(> :not(.hide-smartphone))) {
            display: none;
        }
    }

    .loading-button {
        flex-shrink: 0;
        pointer-events: auto;
    }

    // Icon buttons keep their own look, but still catch clicks
    .button {
        pointer-events: auto;
    }

    .button:not(.icon) {
        position: relative;
        flex-shrink: 0;
        margin: 0;
        border: 0;
        background-image: none;
        pointer-events: auto;

        &:hover {
            opacity: 1;
        }
    }

    // The buttons before the main action shrink when they do not fit
    .st-toolbar-secondary .button:not(.icon) {
        flex-shrink: 1;
        min-width: 0;
    }

    // iOS: glass pills at the bottom left, and the main action at the bottom right
    &.ios {
        // The content fades out behind the buttons
        background: linear-gradient(
            to bottom,
            transparent,
            color-mix(in srgb, var(--color-current-background, #{$color-background}) 80%, transparent)
        );

        > div > div:first-child {
            height: 48px;
            border-radius: 24px;
            color: $ios-glass-label;
            @include ios-glass(92%);
        }

        .st-toolbar-secondary {
            gap: 8px;
            margin-right: auto;
        }

        .button:not(.icon) {
            height: 48px;
            padding: 0 20px;
            border-radius: 24px;
            color: $ios-glass-label;
            font-size: 17px;
            @include ios-glass(92%);
            transition:
                background-color 0.2s,
                color 0.2s,
                transform 0.2s,
                box-shadow 0.2s;

            &:after {
                @include ios-glass-rim;
            }

            &:active:not(:disabled, .disabled) {
                transform: scale(1.05, 1.05);
                background: $ios-glass-pressed;
            }

            &.destructive:not(.primary) {
                color: $color-error;
            }

            // The main action is filled
            &.primary {
                --st-toolbar-fill: #{$color-primary};
                background: var(--st-toolbar-fill);
                color: $color-primary-contrast;

                // Less white on a color
                &:after {
                    --glass-rim: calc(0.4 - var(--is-dark-mode, 0) * 0.1);
                }

                &:active:not(:disabled, .disabled) {
                    background: color-mix(in srgb, var(--st-toolbar-fill), white 14%);
                }
            }

            // Gray glass
            &:disabled,
            &.disabled {
                background: $color-gray-3;
                color: $color-gray-1;
            }
        }
    }

    // A destructive main action is filled too
    &.ios > div > div:last-child > .button.destructive:not(.icon),
    &.ios > div > div:last-child > .loading-button .button.destructive:not(.icon) {
        --st-toolbar-fill: #{$color-error};
        background: var(--st-toolbar-fill);
        color: white;

        &:after {
            --glass-rim: calc(0.4 - var(--is-dark-mode, 0) * 0.1);
        }

        &:active:not(:disabled, .disabled) {
            background: color-mix(in srgb, var(--st-toolbar-fill), white 14%);
        }

        &:disabled,
        &.disabled {
            background: $color-gray-3;
            color: $color-gray-1;
        }
    }

    // Android: the floating toolbar of Material 3, with the main action as a floating action button next to it
    &.android {
        > div {
            padding-bottom: calc(var(--st-safe-area-bottom, 0px) + 12px);
        }

        > div > div:first-child,
        .st-toolbar-secondary {
            height: 64px;
            padding: 0 8px;
            border-radius: 32px;
            background: $color-background-shade;
            @include android-elevation;
        }

        > div > div:first-child {
            padding: 0 24px;
        }

        .st-toolbar-secondary {
            gap: 4px;
            padding: 0 12px;
        }

        .button:not(.icon) {
            box-shadow: none;
            font-size: 15px;
            transition:
                background-color 0.2s,
                border-radius 0.2s;
        }

        // Text buttons inside the toolbar: a pill of 40px with the label large of Material 3, and a background while
        // pressed
        .st-toolbar-secondary .button:not(.icon) {
            height: 40px;
            padding: 0 16px;
            border-radius: 20px;
            background: transparent;
            color: $color-gray-4;
            font-size: 14px;

            &:after {
                display: none;
            }

            &.destructive {
                color: $color-error;
            }

            &:active:not(:disabled, .disabled) {
                background: color-mix(in srgb, #{$color-dark} 10%, transparent);
            }

            &:disabled,
            &.disabled {
                color: $color-gray-2;
            }
        }

        // The (extended) floating action button
        > div > div:last-child > .button:not(.icon),
        > div > div:last-child > .loading-button .button:not(.icon) {
            --st-toolbar-fill: #{$color-primary};
            --st-toolbar-fill-contrast: #{$color-primary-contrast};
            height: 56px;
            padding: 0 20px;
            border-radius: 16px;
            background: var(--st-toolbar-fill);
            color: var(--st-toolbar-fill-contrast);
            @include android-elevation;

            &:after {
                display: none;
            }

            &.destructive {
                --st-toolbar-fill: #{$color-error};
                --st-toolbar-fill-contrast: white;
            }

            // Tonal, when the only action is not a primary one
            &.secundary,
            &.text {
                --st-toolbar-fill: #{$color-primary-background};
                --st-toolbar-fill-contrast: #{$color-primary};
            }

            // Material 3 while pressed: lighter, and the corners get less round
            &:active:not(:disabled, .disabled) {
                background: color-mix(in srgb, var(--st-toolbar-fill), var(--st-toolbar-fill-contrast) 22%);
                border-radius: 12px;
            }

            &:disabled,
            &.disabled {
                background: $color-gray-3;
                color: $color-gray-1;
                box-shadow: none;
            }
        }
    }
}
</style>
