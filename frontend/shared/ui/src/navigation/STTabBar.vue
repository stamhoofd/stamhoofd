<template>
    <nav class="st-tab-bar" :class="{ hidden, ios: isIOS, android: isAndroid }" :aria-label="label" :inert="hidden">
        <div
            ref="containerElement"
            class="st-tab-bar-container"
            :class="{ lifted }"
            v-on="isIOS ? { pointerdown: onPointerdown, touchstart: onTouchstart } : {}"
            @click.capture="onClickCapture"
        >
            <button
                v-for="item in items"
                :key="item.id"
                ref="itemElements"
                class="st-tab-bar-item"
                :class="{ selected: item.id === selected, ripple: rippleIds.has(item.id) }"
                type="button"
                data-testid="tab-button"
                :data-tab-id="item.id"
                :aria-current="item.id === selected ? 'page' : undefined"
                v-on="isAndroid ? { pointerdown: (event: PointerEvent) => onRipplePointerdown(event, item.id) } : {}"
                @click="emit('select', item.id, $event)"
            >
                <ItemContent :item="item" />
            </button>

            <!-- The items again, in the color of a selected item: only the part inside the lens is visible -->
            <span
                v-if="isIOS"
                class="st-tab-bar-lens"
                :class="{ dragging, empty: !visible }"
                :style="{ '--lens-count': items.length, '--lens-position': position }"
                aria-hidden="true"
            >
                <span class="st-tab-bar-lens-glass" />
                <span class="st-tab-bar-lens-window">
                    <span class="st-tab-bar-lens-items">
                        <span v-for="item in items" :key="item.id" class="st-tab-bar-item">
                            <ItemContent :item="item" />
                        </span>
                    </span>
                </span>
            </span>
        </div>
    </nav>
</template>

<script setup lang="ts">
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import type { FunctionalComponent } from 'vue';
import { h, useTemplateRef } from 'vue';
import STIcon from '../typography/STIcon.vue';
import { useTabBarLens } from './useTabBarLens.ts';
import { useTabBarRipple } from './useTabBarRipple.ts';

export type STTabBarItem = {
    id: string;
    /** Already translated. */
    label: string;
    /** Icon name from the Stamhoofd icon set. */
    icon: string;
    /** Short text in the corner of the icon, such as a number of unread items. */
    badge?: string;
};

const props = withDefaults(defineProps<{
    items: STTabBarItem[];
    /** The id of the selected item. */
    selected?: string | null;
    /** Moves the bar out of the window, e.g. while a view shows its own toolbar at the bottom. */
    hidden?: boolean;
    /** Accessible name of the navigation landmark. */
    label?: string;
}>(), {
    selected: null,
    hidden: false,
    label: undefined,
});

const emit = defineEmits<{
    /** Also emitted for the selected item, e.g. to scroll its view to the top. */
    select: [id: string, event: MouseEvent];
}>();

const isIOS = useIsIOS();
const isAndroid = useIsAndroid();

// The bar and the lens show the same content
const ItemContent: FunctionalComponent<{ item: STTabBarItem }> = ({ item }) => h('span', { class: 'st-tab-bar-item-content' }, [
    h('span', { class: 'st-tab-bar-item-icon' }, [
        h(STIcon, { name: item.icon }),
        // Fades in over the other icon when the item is selected
        isAndroid ? h('span', { class: 'st-tab-bar-item-icon-selected' }, h(STIcon, { name: item.icon })) : null,
        item.badge ? h('span', { class: 'st-tab-bar-item-badge' }, item.badge) : null,
    ]),
    h('span', { class: 'st-tab-bar-item-label' }, item.label),
]);
ItemContent.props = ['item'];

const { rippleIds, onPointerdown: onRipplePointerdown } = useTabBarRipple();

const containerElement = useTemplateRef<HTMLElement>('containerElement');
const itemElements = useTemplateRef<HTMLElement[]>('itemElements');

const { position, visible, dragging, lifted, onPointerdown, onTouchstart, onClickCapture } = useTabBarLens({
    enabled: isIOS,
    container: containerElement,
    count: () => props.items.length,
    selectedIndex: () => props.items.findIndex(item => item.id === props.selected),
    // A click, so the event has the button as its currentTarget
    onSelect: index => itemElements.value?.find(element => element.dataset.tabId === props.items[index].id)?.click(),
});
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;
@use '@stamhoofd/scss/base/glass.scss' as *;

// The spring that moves the lens of iOS (response 0.35s, damping 0.8)
$ios-spring: linear(0, 0.079, 0.248, 0.436, 0.608, 0.747, 0.851, 0.922, 0.968, 0.995, 1.009, 1.014, 1.015, 1.013, 1.01, 1.008, 1.005, 1.003, 1);
// The fast spatial spring of Material 3 Expressive (stiffness 800, damping 0.6)
$android-spring: linear(0, 0.126, 0.388, 0.659, 0.874, 1.011, 1.078, 1.095, 1.082, 1.056, 1.031, 1.011, 0.998, 0.992, 0.991, 0.992, 0.995, 0.997, 0.999, 1, 1);
// The same spring to close the indicator: it stops at a width of 0 instead of moving past it
$android-spring-closing: linear(0, 0.126, 0.388, 0.659, 0.874, 1);
// The default effects of Material 3 Expressive
$android-effects: 0.2s cubic-bezier(0.34, 0.8, 0.34, 1);

// The active indicator of Android, which opens from its center, and the ripple on top of it. Nothing else in the bar may be
// drawn again while these move, such as an icon that gets another color: the icons then disappear for some frames in Chrome.
@mixin android-indicator($radius) {
    position: relative;
    isolation: isolate;

    &::before,
    &::after {
        content: '';
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
        z-index: -1;
        border-radius: $radius;
        opacity: 0;
    }

    // Secondary container
    &::before {
        background: $color-primary-light;
        transform: scaleX(0);
        transition:
            transform 0.1s var(--tab-bar-spring-closing),
            opacity $android-effects;

        @media (prefers-reduced-motion: reduce) {
            transform: none;
            transition: opacity $android-effects;
        }
    }

    &::after {
        background: color-mix(in srgb, #{$color-dark} 10%, transparent);
        // The circle of the ripple starts at 60% of the width, and is higher than the indicator from the start
        transform: scaleX(0.6);
        // Fades out at its full size
        transition:
            opacity 0.15s linear,
            transform 0s 0.15s;

        @media (prefers-reduced-motion: reduce) {
            transform: none;
        }
    }
}

@mixin android-indicator-selected {
    &::before {
        opacity: 1;
        transform: none;
        transition:
            transform 0.4s var(--tab-bar-spring),
            opacity $android-effects;
    }
}

@mixin android-indicator-ripple {
    &::after {
        opacity: 1;
        transform: none;
        transition:
            opacity 0.075s linear,
            transform 0.225s cubic-bezier(0.4, 0, 0.2, 1);
    }
}

// The bar is fixed to the bottom of the window. It takes 80px above the safe area. On Android it takes 64px, above the
// safe area or at least 8px: the parent keeps that room free.
.st-tab-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1000;
    box-sizing: content-box;
    height: 80px;
    padding-bottom: var(--st-safe-area-bottom, 0px);
    background: color-mix(in srgb, #{$color-background} 70%, transparent);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    user-select: none;
    -webkit-user-select: none;
    transition:
        transform 0.2s,
        opacity 0.2s;

    &.hidden {
        opacity: 0;
        transform: translateY(100%);
        pointer-events: none;
    }
}

.st-tab-bar-container {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    height: 100%;
}

.st-tab-bar-item {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: $color-gray-4;
    font: inherit;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    &.selected {
        @include color-on-background($color-primary);
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: -4px;
        border-radius: $border-radius;
    }
}

.st-tab-bar-item-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    min-width: 0;
    max-width: 100%;
    transition: opacity 0.2s;
}

@media (hover: hover) {
    .st-tab-bar:not(.ios, .android) .st-tab-bar-item:hover .st-tab-bar-item-content {
        opacity: 0.5;
        transition: opacity 0s;
    }
}

.st-tab-bar-item-icon {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
}

.st-tab-bar-item-label {
    max-width: 100%;
    overflow: hidden;
    font-size: 12px;
    font-weight: $font-weight-semibold;
    line-height: 1;
    text-overflow: ellipsis;
    white-space: nowrap;

    @media (max-width: 350px) {
        font-size: 11px;
    }
}

.st-tab-bar-item-badge {
    position: absolute;
    left: 50%;
    top: 0;
    box-sizing: border-box;
    height: 16px;
    min-width: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background: $color-error;
    color: white;
    font-size: 11px;
    font-weight: $font-weight-bold;
    line-height: 16px;
    text-align: center;
    transform: translate(4px, -30%);
}

// iOS: a glass capsule that floats above the content
.st-tab-bar.ios {
    --tab-bar-spring: cubic-bezier(0.2, 0.9, 0.3, 1.02);

    @supports (transition-timing-function: linear(0, 1)) {
        --tab-bar-spring: #{$ios-spring};
    }

    background: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    // Only the capsule catches clicks
    pointer-events: none;

    // The content fades out behind the capsule
    &:before {
        content: '';
        position: absolute;
        inset: 0;
        z-index: -1;
        background: linear-gradient(
            to bottom,
            transparent,
            color-mix(in srgb, var(--color-current-background, #{$color-background}) 80%, transparent)
        );
    }

    .st-tab-bar-container {
        position: absolute;
        left: 50%;
        // Partly inside the safe area, like the tab bar of iOS
        bottom: max(12px, calc(var(--st-safe-area-bottom, 0px) - 12px));
        box-sizing: border-box;
        display: flex;
        width: calc(100% - 40px);
        max-width: 460px;
        height: 62px;
        padding: 4px;
        border-radius: 31px;
        transform: translateX(-50%);
        transition: transform 0.45s var(--tab-bar-spring);
        // The lens follows the finger
        touch-action: none;
        pointer-events: auto;
        @include ios-glass(60%);
        // A strong blur: a bar covers text, which stays out of the way without hiding the content below
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);

        &:after {
            @include ios-glass-rim;
        }

        // The whole bar grows a little while a finger is on it
        &.lifted {
            transform: translateX(-50%) scale(1.025);
        }

        @media (prefers-reduced-motion: reduce) {
            transition: none;

            &.lifted {
                transform: translateX(-50%);
            }
        }
    }

    .st-tab-bar-item {
        position: relative;
        z-index: 1;
        flex: 1 1 0;
        border-radius: 27px;
        color: $ios-glass-label;
        touch-action: none;
    }

    // The lens at rest is transparent and shows the item itself
    .st-tab-bar-container:not(.lifted) > .st-tab-bar-item.selected .st-tab-bar-item-content {
        opacity: 0;
        transition: none;
    }

    .st-tab-bar-container.lifted > .st-tab-bar-item .st-tab-bar-item-content {
        transition: none;
    }

    .st-tab-bar-item-content {
        gap: 3px;
        padding: 0 6px;
    }

    .st-tab-bar-item-label {
        font-size: 10px;
        font-weight: $font-weight-semibold;
        line-height: 12px;
    }
}

// iOS: the selected item lies a little deeper in the glass. While a finger is on the bar, that surface lifts off as a
// lens that is larger than the bar, magnifies the items below it and shows them in the color of a selected item.
.st-tab-bar-lens {
    $padding: 4px;
    $magnification: 1.12;

    position: absolute;
    left: $padding;
    top: $padding;
    bottom: $padding;
    z-index: 2;
    width: calc((100% - #{$padding * 2}) / var(--lens-count));
    transform: translateX(calc(var(--lens-position) * 100%));
    transition:
        transform 0.45s var(--tab-bar-spring),
        opacity 0.2s;
    pointer-events: none;

    &.empty {
        opacity: 0;
    }

    .st-tab-bar-lens-glass,
    .st-tab-bar-lens-window {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
        border-radius: 27px;
        transition: transform 0.45s var(--tab-bar-spring);
    }

    .st-tab-bar-lens-glass {
        background: color-mix(in srgb, #{$color-dark} 8%, transparent);

        // The lifted glass hides the items below it: the lens shows its own, magnified items
        &:before {
            content: '';
            position: absolute;
            top: 0;
            right: 0;
            bottom: 0;
            left: 0;
            border-radius: inherit;
            @include ios-glass(100%);
            -webkit-backdrop-filter: none;
            backdrop-filter: none;
            box-shadow:
                0 0 0 0.5px rgba(0, 0, 0, 0.1),
                0 4px 14px 0 rgba(0, 0, 0, 0.12);

            // Without color-mix the glass has no background, and the items below would show through
            @supports not (color: color-mix(in srgb, red, blue)) {
                background: $color-background;
            }
        }

        &:after {
            @include ios-glass-rim;
        }

        &:before,
        &:after {
            opacity: 0;
            transition: opacity 0.25s;
        }
    }

    .st-tab-bar-lens-window {
        overflow: hidden;
        // Older versions of Safari ignore the rounded corners while the items inside move
        isolation: isolate;
    }

    // Moves against the lens, so its items stay on top of the items of the bar
    .st-tab-bar-lens-items {
        display: flex;
        width: calc(100% * var(--lens-count));
        height: 100%;
        transform: translateX(calc(var(--lens-position) * -100% / var(--lens-count)));
        transition: transform 0.45s var(--tab-bar-spring);
    }

    .st-tab-bar.ios & .st-tab-bar-item {
        @include color-on-background($color-primary);
    }

    // Right behind the finger. Both get the same transition, so they stay aligned.
    &.dragging,
    &.dragging .st-tab-bar-lens-items {
        transition: transform 0.1s ease-out;
    }

    .lifted > & {
        .st-tab-bar-lens-glass {
            transform: scale($magnification, 1.33);

            &:before,
            &:after {
                opacity: 1;
                transition-duration: 0.08s;
            }
        }

        .st-tab-bar-lens-window {
            transform: scale($magnification);
        }
    }

    @media (prefers-reduced-motion: reduce) {
        &,
        &.dragging,
        &.dragging .st-tab-bar-lens-items,
        .st-tab-bar-lens-items,
        .st-tab-bar-lens-glass,
        .st-tab-bar-lens-window {
            transition: none;
        }

        .lifted > & .st-tab-bar-lens-glass,
        .lifted > & .st-tab-bar-lens-window {
            transform: none;
        }
    }
}

// Android: the navigation bar of Material 3 (Expressive), with the sizes of its design tokens
.st-tab-bar.android {
    --tab-bar-spring: cubic-bezier(0.42, 1.67, 0.21, 0.9);
    --tab-bar-spring-closing: ease-in-out;

    @supports (transition-timing-function: linear(0, 1)) {
        --tab-bar-spring: #{$android-spring};
        --tab-bar-spring-closing: #{$android-spring-closing};
    }

    height: 64px;
    // Room below the labels when the system has no bar of its own there
    padding-bottom: max(var(--st-safe-area-bottom, 0px), 8px);
    background: $color-background-shade;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;

    // On surface variant
    .st-tab-bar-item {
        color: $color-dark-lighter;

        &:focus-visible {
            outline: none;
        }
    }

    .st-tab-bar-item-content {
        gap: 4px;
    }

    // The active indicator: a pill of 56 by 32px around the icon of 24px
    .st-tab-bar-item-icon {
        width: 56px;
        height: 32px;
        @include android-indicator(16px);
    }

    .st-tab-bar-item.ripple .st-tab-bar-item-icon,
    .st-tab-bar-item:focus-visible .st-tab-bar-item-icon {
        @include android-indicator-ripple;
    }

    .st-tab-bar-item.selected .st-tab-bar-item-icon {
        @include android-indicator-selected;
    }

    // On secondary container. A second icon that fades in, instead of a change of color.
    .st-tab-bar-item-icon-selected {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: $color-primary-dark;
        opacity: 0;
        transition: opacity $android-effects;
        will-change: opacity;
    }

    .st-tab-bar-item.selected .st-tab-bar-item-icon-selected {
        opacity: 1;
    }

    // Label medium. The label of the selected item keeps its color: only the icon and the indicator change.
    // Our font is wider than the font of Material 3, so the letters are closer together to keep room between the labels.
    .st-tab-bar-item-label {
        font-size: 12px;
        font-weight: $font-weight-medium;
        line-height: 16px;
        letter-spacing: -0.3px;
    }

    .st-tab-bar-item-badge {
        left: 50%;
        top: 2px;
        transform: translate(2px, 0);
    }

    // Medium windows and wider: the label next to the icon, and the indicator of 40px high around both
    @media (min-width: 600px) {
        // The items are centered: 3 items take at least 60% of the bar, and every extra item 10% more. An item with a
        // long label grows, up to its share of the whole bar.
        .st-tab-bar-container {
            display: flex;
            justify-content: center;

            @for $count from 1 through 6 {
                &:has(> :nth-child(#{$count}):last-child) > .st-tab-bar-item {
                    min-width: calc(10% * #{$count + 3} / #{$count});
                    max-width: calc(100% / #{$count});
                }
            }
        }

        // More than six items share the bar
        .st-tab-bar-item {
            flex: 0 1 auto;
        }

        .st-tab-bar-item-content {
            flex-direction: row;
            gap: 4px;
            height: 40px;
            padding: 0 16px;
            @include android-indicator(20px);
        }

        .st-tab-bar-item-icon {
            width: auto;
            height: auto;

            &::before,
            &::after {
                display: none;
            }
        }

        .st-tab-bar-item.ripple .st-tab-bar-item-content,
        .st-tab-bar-item:focus-visible .st-tab-bar-item-content {
            @include android-indicator-ripple;
        }

        .st-tab-bar-item.selected .st-tab-bar-item-content {
            @include android-indicator-selected;
        }

        .st-tab-bar-item-badge {
            left: 100%;
            top: 0;
            transform: translate(-8px, -30%);
        }
    }
}
</style>
