<template>
    <component
        :is="href === undefined ? 'button' : 'a'"
        class="button st-button"
        :class="classes"
        :type="href === undefined ? type : undefined"
        :href="href !== undefined && !disabled ? href : undefined"
        :disabled="href === undefined ? disabled : undefined"
        :aria-disabled="href !== undefined && disabled ? 'true' : undefined"
        :aria-busy="loading ? 'true' : undefined"
        :aria-label="label || undefined"
        @click="onClick"
    >
        <template v-if="variant !== 'icon'">
            <STIcon v-if="icon" :name="icon" />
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
     * Look of the button. `outline` is the small bordered button of `button secundary overlay`.
     * `icon` shows only the icon, and needs a `label`.
     */
    variant?: 'primary' | 'secondary' | 'destructive' | 'outline' | 'text' | 'icon';
    /** Only text and icon buttons have a small size. */
    size?: 'small' | 'medium';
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

function onClick(event: MouseEvent) {
    if (props.disabled || props.loading) {
        event.preventDefault();
        return;
    }
    emit('click', event);
}
</script>

<style lang="scss" scoped>
.st-button[aria-busy='true'] {
    position: relative;
    --st-spinner-color: currentColor;

    // Hidden instead of removed, so the button keeps its width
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
