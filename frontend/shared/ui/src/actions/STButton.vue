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
            @click="onClick"
        >
            <template v-if="variant !== 'icon'">
                <STIcon v-if="icon" :name="icon" :size="iconSize" />
                <span v-if="$slots.default"><slot /></span>
            </template>
            <span v-if="loading" class="st-button-spinner">
                <STSpinner />
            </span>
        </component>
    </component>
</template>

<script setup lang="ts">
import type { FunctionalComponent } from 'vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import STProgressOutline from '../feedback/STProgressOutline.vue';
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';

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
     * Milliseconds that the button stays disabled after it is mounted, with an outline that fills up.
     * For an action that cannot be undone, so the user does not confirm it by reflex.
     */
    delay?: number;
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
    delay: undefined,
});

defineSlots<{
    /** The text of the button. Not shown for icon buttons. */
    default?: () => unknown;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();

// The delay counts from the moment the button is mounted
const delay = props.delay;
const availableAt = delay ? Date.now() + delay : 0;
const now = ref(Date.now());
let frame: number | undefined;

function tick() {
    now.value = Date.now();
    frame = now.value < availableAt ? requestAnimationFrame(tick) : undefined;
}

if (delay) {
    tick();
}

onBeforeUnmount(() => {
    if (frame !== undefined) {
        cancelAnimationFrame(frame);
    }
});

const progress = computed(() => {
    if (!delay) {
        return 100;
    }
    const elapsed = Math.min(1, Math.max(0, 1 - (availableAt - now.value) / delay));
    // Ease out
    return (1 - Math.pow(1 - elapsed, 3)) * 100;
});

const waiting = computed(() => !!delay && now.value < availableAt);
const inactive = computed(() => props.disabled || waiting.value);

// Without a delay the button is the root element, as before
const WithoutOutline: FunctionalComponent = (_, { slots }) => slots.default?.();
const wrapper = delay ? STProgressOutline : WithoutOutline;
const wrapperProps = computed(() => delay
    ? { 'progress': progress.value, 'radius': 13, 'class': 'st-button-delay', 'data-variant': props.variant, 'data-width': props.width }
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
    color: $color-gray-2;

    // The button fills the outline when a parent stretches it, e.g. in a column of buttons
    > .st-button {
        flex-grow: 1;
    }

    &[data-width='full'] {
        display: flex;
        width: 100%;
    }

    &[data-variant='destructive'] {
        color: $color-error;

        :deep(.progress-outline-svg > rect.bar) {
            opacity: 0.4;
        }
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

.st-button-spinner {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
}
</style>
