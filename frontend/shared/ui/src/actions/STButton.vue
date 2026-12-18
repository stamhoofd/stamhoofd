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
</template>

<script setup lang="ts">
import { computed } from 'vue';
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';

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
});

defineSlots<{
    /** The text of the button. Not shown for icon buttons. */
    default?: () => unknown;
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
    text: ['text'],
    icon: ['icon'],
} as const;

const classes = computed(() => [
    ...variantClasses[props.variant],
    props.variant === 'icon' ? props.icon : undefined,
    {
        small: props.size === 'small',
        full: props.width === 'full',
        disabled: props.disabled && props.href !== undefined,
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
