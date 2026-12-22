<template>
    <component :is="wrapper" v-bind="wrapperProps">
        <component
            :is="href === undefined ? 'button' : 'a'"
            class="button st-button"
            v-bind="$attrs"
            :class="classes"
            :type="href === undefined ? type : undefined"
            :href="href !== undefined && !inactive ? href : undefined"
            :disabled="href === undefined ? inactive : undefined"
            :aria-disabled="href !== undefined && inactive ? 'true' : undefined"
            :role="href !== undefined && inactive ? 'link' : undefined"
            :aria-busy="loading ? 'true' : undefined"
            :aria-label="label || undefined"
            :data-size="size"
            :data-touch-area="touchAreaStyle ? '' : undefined"
            :style="touchAreaStyle"
            @click="onClick"
        >
            <template v-if="variant !== 'icon'">
                <STIcon v-if="icon" :name="icon" :size="iconSize" />
                <span v-if="$slots.default"><slot /></span>
            </template>
            <span v-if="loading" class="st-button-spinner">
                <STSpinner />
            </span>
            <!-- After the spinner, so its margins as the last child stay while loading -->
            <slot v-if="variant !== 'icon'" name="trailing" />
        </component>
    </component>
</template>

<script setup lang="ts">
import type { FunctionalComponent } from 'vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import STProgressOutline from '../feedback/STProgressOutline.vue';
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';
import { isWaiting } from './isWaiting';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(defineProps<{
    /**
     * Look of the button. `outline` is the small bordered button of `button secundary overlay`, with the border,
     * radius and shadow of an STDropdown.
     * `icon` shows only the icon, and needs a `label`.
     */
    variant?: 'primary' | 'secondary' | 'destructive' | 'outline' | 'text' | 'icon';
    /**
     * Text and icon buttons have a small size. Outline buttons are 28 px (small), 36 px (medium) or 40 px (large),
     * to match the height of the filter pills next to them. Only outline buttons have a large size.
     */
    size?: 'small' | 'medium' | 'large';
    /** `full` stretches primary, secondary and destructive buttons to the width of their parent. */
    width?: 'auto' | 'full';
    /** Icon name from the Stamhoofd icon set, shown before the text. */
    icon?: string;
    /** Accessible name. Required for icon buttons, which have no visible text. */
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
    /**
     * Time (`Date.now()` plus a wait) until which the button stays disabled, with an outline that fills up.
     * For an action that cannot be undone, so the user does not confirm it by reflex.
     *
     * The view that owns the action sets it, e.g. when it opens a dialog, and passes the same time to every
     * button of that action. The button only blocks its own click: check `isWaiting(availableAt)` in the
     * handler as well when the action also starts from a shortcut or a form submit.
     */
    availableAt?: number;
}>(), {
    variant: 'secondary',
    size: 'medium',
    width: 'auto',
    icon: undefined,
    label: undefined,
    disabled: false,
    loading: false,
    type: 'button',
    href: undefined,
    availableAt: undefined,
});

defineSlots<{
    /** The text of the button. Not shown for icon buttons. */
    default?: () => unknown;
    /** A trailing icon or badge beside the label. */
    trailing?: () => unknown;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();

// Below this the outline would only flash, so the button waits without it
const MIN_ANIMATED_WAIT = 100;

const now = ref(Date.now());
// The outline fills up from the moment the button gets the time, so a button that appears later starts empty
const since = ref(now.value);
const outlined = ref(false);
let frame: number | undefined;

function tick() {
    now.value = Date.now();
    frame = isWaiting(props.availableAt, now.value) ? requestAnimationFrame(tick) : undefined;
}

watch(() => props.availableAt, (availableAt) => {
    now.value = Date.now();
    since.value = now.value;
    if (availableAt === undefined || availableAt <= now.value) {
        return;
    }
    // The outline stays once it was shown: removing it would mount the button again and lose the focus
    if (availableAt - now.value >= MIN_ANIMATED_WAIT) {
        outlined.value = true;
    }
    if (frame === undefined) {
        frame = requestAnimationFrame(tick);
    }
}, { immediate: true });

onBeforeUnmount(() => {
    if (frame !== undefined) {
        cancelAnimationFrame(frame);
    }
});

const waiting = computed(() => isWaiting(props.availableAt, now.value));

const progress = computed(() => {
    if (!waiting.value || props.availableAt === undefined || props.availableAt - since.value < MIN_ANIMATED_WAIT) {
        return 100;
    }
    const elapsed = Math.min(1, Math.max(0, (now.value - since.value) / (props.availableAt - since.value)));
    // Ease out
    return (1 - Math.pow(1 - elapsed, 3)) * 100;
});

const inactive = computed(() => props.disabled || waiting.value);

// Without an outline the button stays the root element, so a parent can focus it through `$el` and style it
const WithoutOutline: FunctionalComponent = (_, { slots }) => slots.default?.()[0];
const wrapper = computed(() => outlined.value ? STProgressOutline : WithoutOutline);
const wrapperProps = computed(() => outlined.value
    ? { 'progress': progress.value, 'radius': 13, 'muted': props.variant === 'destructive', 'class': 'st-button-delay', 'data-variant': props.variant, 'data-width': props.width }
    : {});

// The classes of @stamhoofd/scss, so existing styles keep working
const variantClasses = {
    primary: ['primary'],
    secondary: ['secundary'],
    destructive: ['destructive'],
    outline: ['secundary', 'overlay'],
    text: ['text'],
    icon: ['icon'],
} as const;

const classes = computed(() => [
    ...variantClasses[props.variant],
    props.variant === 'icon' ? props.icon : undefined,
    {
        small: props.size === 'small',
        full: props.width === 'full',
        disabled: inactive.value && props.href !== undefined,
    },
]);

// The icon sizes that icons.scss gives a span.icon inside these buttons
const iconSize = computed(() => {
    if ((props.variant === 'text' || props.variant === 'outline') && props.size === 'small') {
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
    const size = props.size === 'small' ? 20 : 24;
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
    if (inactive.value || props.loading) {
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
            box-shadow:
                0 0 0 2px var(--color-current-background, #{$color-background}),
                0 0 0 4px $color-gray-1;
        }
    }

    &[data-size='small'] {
        height: 28px;
        padding: 0 10px;

        // Overrides the 20 px icon of .button.secundary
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

    &[data-size='large'] {
        height: 40px;
    }
}

// The colors of a disabled button
.st-button-delay {
    display: inline-flex;
    // The toolbar can stretch a single action, including its outline.
    flex-grow: var(--st-toolbar-action-grow, 0);
    width: var(--st-toolbar-action-width, auto);
    color: $color-gray-2;

    // The button fills the outline when a parent stretches it, e.g. in a column of buttons
    > .st-button {
        flex-grow: 1;
    }

    // A text button keeps its own width in a toolbar, with or without a wait
    &[data-variant='text'] {
        flex-grow: 0;
    }

    &[data-width='full'] {
        display: flex;
        width: 100%;
    }

    &[data-variant='destructive'] {
        color: $color-error;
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
