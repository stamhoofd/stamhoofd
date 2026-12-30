<template>
    <component
        :is="href === undefined ? 'button' : 'a'"
        class="button st-button"
        :class="classes"
        :type="href === undefined ? type : undefined"
        :href="href !== undefined && !disabled ? href : undefined"
        :disabled="href === undefined ? disabled : undefined"
        :aria-disabled="href !== undefined && disabled ? 'true' : undefined"
        :role="href !== undefined && disabled ? 'link' : undefined"
        :aria-busy="loading ? 'true' : undefined"
        :aria-label="label || undefined"
        :data-size="size"
        :data-icon-only="variant === 'outline' && icon && !$slots.default && !$slots.suffix ? '' : undefined"
        :data-touch-area="touchAreaStyle ? '' : undefined"
        :style="touchAreaStyle"
        @click="onClick"
    >
        <template v-if="variant !== 'icon'">
            <STIcon v-if="icon" :name="icon" :size="iconSize" :variant="iconVariant" />
            <span v-if="$slots.default"><slot /></span>
            <slot name="suffix" />
        </template>
        <span v-if="loading" class="st-button-spinner">
            <STSpinner />
        </span>
    </component>
</template>

<script setup lang="ts">
import type { AnchorHTMLAttributes } from 'vue';
import { computed } from 'vue';
import STSpinner from '../feedback/STSpinner.vue';
import type { IconVariant } from '../typography/IconVariant.ts';
import STIcon from '../typography/STIcon.vue';

/** Attributes of the rendered link. They are passed on to the element, so they are not props. */
type LinkAttributes = Pick<AnchorHTMLAttributes, 'target' | 'rel'>;

const props = withDefaults(defineProps<{
    /**
     * Look of the button. `outline` is the small bordered button of `button secundary overlay`, with the border,
     * radius and shadow of an STDropdown. With only an `icon` it is a square, and needs a `label`.
     * `photo` is a pill on top of a photo: yellow text on a dark, see-through background, in both themes.
     * `icon` shows only the icon, and needs a `label`.
     * `plain` has no look of its own: for a title or a line of text that can be clicked, and keeps the style of its content.
     */
    variant?: 'primary' | 'secondary' | 'destructive' | 'outline' | 'photo' | 'text' | 'icon' | 'plain';
    /**
     * Primary, secondary, destructive and outline buttons are 28 px (small), 36 px (medium) or 40 px (large).
     * Photo buttons always have the same size. Text and icon buttons have a small size, and look the same as medium and large.
     * Only icon buttons have a tiny size: a 16 px icon inside a line of small text.
     */
    size?: 'tiny' | 'small' | 'medium' | 'large';
    /** `full` stretches primary, secondary and destructive buttons to the width of their parent. */
    width?: 'auto' | 'full';
    /** Icon name from the Stamhoofd icon set, shown before the text. */
    icon?: string;
    /** Color of the icon, when it shows a status. Not for icon buttons. */
    iconVariant?: IconVariant;
    /** Accessible name. Required for buttons with only an icon, which have no visible text. */
    label?: string;
    disabled?: boolean;
    /** Shows a spinner and ignores clicks, without moving the focus away from the button. */
    loading?: boolean;
    type?: 'button' | 'submit' | 'reset';
    /** Renders a link instead of a button. */
    href?: string;
    /**
     * Icon buttons on touch screens: grows the touch area to at least 44 × 44 px around the icon, without moving the icon
     * or changing the layout. Each side grows evenly, up to the room set for that side in pixels; the opposite side then
     * grows the rest. For example `{ top: 9, left: 10 }` for a button 9 px below an edge that taps must not cross, such as
     * the top of a header below the handle of a bottom sheet. The Android hit animation stays centered on the icon.
     * Assumes the plain icon button, whose size is the size of its icon.
     */
    touchArea?: { top?: number; right?: number; bottom?: number; left?: number };
} & /* @vue-ignore */ LinkAttributes>(), {
    variant: 'secondary',
    size: 'large',
    width: 'auto',
    icon: undefined,
    iconVariant: undefined,
    label: undefined,
    disabled: false,
    loading: false,
    type: 'button',
    href: undefined,
});

defineSlots<{
    /** The text of the button. Not shown for icon buttons. */
    default?: () => unknown;
    /** After the text, such as an arrow or a count. Not shown for icon buttons. */
    suffix?: () => unknown;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();

// The classes of @stamhoofd/scss, so existing styles keep working
const variantClasses = {
    primary: ['primary'],
    secondary: ['secundary'],
    destructive: ['destructive'],
    outline: ['secundary', 'overlay'],
    photo: ['photo'],
    text: ['text'],
    icon: ['icon'],
    plain: ['plain'],
} as const;

const classes = computed(() => [
    ...variantClasses[props.variant],
    props.variant === 'icon' ? props.icon : undefined,
    {
        tiny: props.size === 'tiny',
        small: props.size === 'small',
        full: props.width === 'full',
        disabled: props.disabled && props.href !== undefined,
    },
]);

// The icon sizes that icons.scss gives a span.icon inside these buttons
const iconSize = computed(() => {
    if (props.size === 'small' && props.variant !== 'icon') {
        return 'small';
    }
    if (props.variant === 'destructive') {
        return 'large';
    }
    return 'medium';
});

/** The minimum touch area on touch screens. */
const minimumTouchSize = 44;

/** How much the touch area grows on both sides of one axis, given the room on each side. */
function grow(size: number, start: number | undefined, end: number | undefined) {
    const needed = Math.max(0, minimumTouchSize - size);
    const after = Math.min(needed - Math.min(needed / 2, start ?? Infinity), end ?? Infinity);
    const before = Math.min(needed - after, start ?? Infinity);
    return [before, after];
}

const touchAreaStyle = computed(() => {
    if (!props.touchArea || props.variant !== 'icon') {
        return undefined;
    }
    // The size of the icon, from icons.scss
    const size = { tiny: 16, small: 20, medium: 24, large: 24 }[props.size];
    const [top, bottom] = grow(size, props.touchArea.top, props.touchArea.bottom);
    const [left, right] = grow(size, props.touchArea.left, props.touchArea.right);
    return {
        '--st-button-touch-top': `${top}px`,
        '--st-button-touch-right': `${right}px`,
        '--st-button-touch-bottom': `${bottom}px`,
        '--st-button-touch-left': `${left}px`,
    };
});

function onClick(event: MouseEvent) {
    if (props.disabled || props.loading) {
        event.preventDefault();
        return;
    }
    emit('click', event);
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

// Looks like an STDropdown, so it fits between dropdowns and filter pills.
// .button makes it more specific than .button.secundary.overlay, whatever order the stylesheets load in.
.button.st-button.overlay {
    padding: 0 15px;
    border-radius: $border-radius;

    &:not(:disabled, .disabled) {
        @extend %style-input-shadow;
    }

    // The focus ring of the secondary button, which the shadow above would replace
    @media (any-hover: hover) and (any-pointer: fine) {
        &.focus-visible:not(:disabled),
        &:focus-visible {
            @include color-on-background($color-primary, (border-color, --ring-color));
            box-shadow: 0 0 0 1px var(--ring-color);
        }
    }

    &[data-size='small'] {
        height: 28px;
        padding: 0 10px;
    }

    &[data-size='large'] {
        height: 40px;
    }
}

.button.st-button.plain {
    display: flex;
    align-items: center;
    gap: 2px;
    width: fit-content;
    max-width: 100%;
    font: inherit;
    text-align: left;

    > span {
        min-width: 0;
    }

    @media (hover: hover) {
        &:hover:not(:disabled, .disabled) {
            opacity: 0.6;
        }
    }

    &:active:not(:disabled, .disabled) {
        opacity: 0.4;
    }

    &:focus-visible {
        @include focus-outline;
    }

    &:disabled,
    &.disabled {
        opacity: 0.4;
        cursor: default;
    }
}

.button.st-button.photo {
    @extend %style-button-small;
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    border: 0;
    border-radius: 16px;
    // Readable on every photo, light or dark
    color: #ffd60a;
    background: rgba(30, 30, 30, 0.65);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    white-space: nowrap;
    transition: background-color 0.15s;

    // A touch area of 44 px
    &::after {
        content: '';
        position: absolute;
        inset: -6px;
    }

    @media (any-hover: hover) and (any-pointer: fine) {
        &:hover:not(:disabled, .disabled) {
            background: rgba(30, 30, 30, 0.8);
        }

        &:focus-visible {
            @include focus-outline;
            outline-offset: 1px;
        }
    }

    &:active:not(:disabled, .disabled) {
        background: rgba(30, 30, 30, 0.95);
    }

    &:disabled,
    &.disabled {
        opacity: 0.4;
        cursor: default;
    }
}

// As high as the small and medium outline buttons. The padding excludes the border.
.button.st-button.primary[data-size='small'],
.button.st-button.secundary:not(.overlay)[data-size='small'],
.button.st-button.destructive[data-size='small'] {
    height: 28px;
    padding: 0 11px;
}

.button.st-button.primary[data-size='medium'],
.button.st-button.secundary:not(.overlay)[data-size='medium'],
.button.st-button.destructive[data-size='medium'] {
    height: 36px;
    padding: 0 19px;

    > .icon:first-child {
        width: 20px;
        height: 20px;
        margin-right: 8px;
        margin-left: -3px;
        font-size: 20px;

        &::before {
            font-size: 20px;
        }
    }
}

// Centers the 16 px icon on a line of small text
.button.st-button.icon[data-size='tiny'] {
    vertical-align: -3px;
}

// Overrides the larger icon and margins of the medium buttons
.button.st-button.overlay[data-size='small'],
.button.st-button.primary[data-size='small'],
.button.st-button.secundary[data-size='small'],
.button.st-button.destructive[data-size='small'] {
    > .icon:first-child {
        width: 16px;
        height: 16px;
        margin-right: 6px;
        margin-left: -2px;
        font-size: 16px;

        &::before {
            font-size: 16px;
        }
    }
}

// At least a square, so a grid can still stretch it
.button.st-button.overlay[data-icon-only] {
    justify-content: center;
    box-sizing: border-box;
    min-width: 36px;
    padding: 0;

    &[data-size='small'] {
        min-width: 28px;
    }

    &[data-size='large'] {
        min-width: 40px;
    }

    > .icon:first-child {
        margin: 0;
    }
}

.st-button[aria-busy='true'] {
    position: relative;
    --st-spinner-color: currentColor;

    // Hidden instead of removed, so the text keeps its space
    > :not(.st-button-spinner),
    &.icon::before {
        opacity: 0;
    }
}

// The padding is the touch area and the negative margins keep the layout. ::after is the 10 px breakout of an icon button,
// or the hit animation on Android: it takes no taps, so the touch area stays within the room of each side.
.button.st-button[data-touch-area] {
    @media (pointer: coarse) {
        box-sizing: content-box;
        padding: var(--st-button-touch-top) var(--st-button-touch-right) var(--st-button-touch-bottom) var(--st-button-touch-left);
        margin: calc(-1 * var(--st-button-touch-top)) calc(-1 * var(--st-button-touch-right)) calc(-1 * var(--st-button-touch-bottom)) calc(-1 * var(--st-button-touch-left));

        // Android centers the hit animation with left and top 50% !important: in the middle of the icon instead of the padding
        --st-button-icon-x: calc(var(--st-button-touch-left) + (100% - var(--st-button-touch-left) - var(--st-button-touch-right)) / 2);
        --st-button-icon-y: calc(var(--st-button-touch-top) + (100% - var(--st-button-touch-top) - var(--st-button-touch-bottom)) / 2);

        &::after {
            left: var(--st-button-icon-x) !important;
            top: var(--st-button-icon-y) !important;
            pointer-events: none;
        }

        > .st-button-spinner {
            left: var(--st-button-icon-x);
            top: var(--st-button-icon-y);
        }
    }
}

.st-button-spinner {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
}
</style>
