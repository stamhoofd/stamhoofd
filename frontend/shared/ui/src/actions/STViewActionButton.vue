<template>
    <STProgressOutline v-if="delay" class="st-view-action-button-delay" :class="look.color" :progress="progress" :radius="look.shape === 'pill' ? 24 : 13">
        <component :is="button" />
    </STProgressOutline>
    <component :is="button" v-else />
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useOS } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, h, onBeforeUnmount, ref, useAttrs, watch } from 'vue';
import STProgressOutline from '../feedback/STProgressOutline.vue';
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';
import STButton from './STButton.vue';
import type { ViewAction, ViewActionPlacement } from './viewAction.ts';
import { getViewActionLook } from './viewAction.ts';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(defineProps<{
    /** What the button does. Decides its text, icon and color. */
    action: ViewAction;
    /** The bar the button is in, from `getViewActionPlacement`. */
    placement: ViewActionPlacement;
    disabled?: boolean;
    /** Shows a spinner and does not submit. */
    loading?: boolean;
}>(), {
    disabled: false,
    loading: false,
});

const $t = useTranslate();
const os = useOS();
const attrs = useAttrs();

const look = computed(() => getViewActionLook(props.action, props.placement, os));
const count = computed(() => ('count' in props.action ? props.action.count : undefined));
const text = computed(() => {
    switch (props.action.type) {
        case 'save': return $t('%1Op');
        case 'send': return $t('%1DC');
        case 'next': return props.action.text ?? $t('%16p');
        default: return props.action.text;
    }
});

const delay = computed(() => (props.action.type === 'destructive' ? props.action.delay : undefined));
const now = ref(Date.now());
const availableAt = ref(0);
let animationFrame: number | null = null;

function tick() {
    now.value = Date.now();
    animationFrame = availableAt.value > now.value ? requestAnimationFrame(tick) : null;
}

watch(delay, (value) => {
    availableAt.value = value ? Date.now() + value : 0;
    if (animationFrame === null) {
        tick();
    }
}, { immediate: true });

onBeforeUnmount(() => {
    if (animationFrame !== null) {
        cancelAnimationFrame(animationFrame);
    }
});

const progress = computed(() => {
    if (!delay.value || availableAt.value <= now.value) {
        return 100;
    }
    const elapsed = 1 - (availableAt.value - now.value) / delay.value;
    // Slows down towards the end
    return (1 - Math.pow(1 - Math.max(0, elapsed), 3)) * 100;
});

const isDisabled = computed(() => props.disabled || progress.value < 100);

function onClick(event: MouseEvent) {
    if (isDisabled.value || props.loading) {
        event.preventDefault();
    }
}

function button() {
    if (look.value.shape === 'button') {
        return h(STButton, {
            ...attrs,
            class: ['st-view-action-button', attrs.class],
            variant: look.value.color,
            // Small in the navigation bar, so it leaves room above and below it
            size: props.placement === 'toolbar' ? 'large' : 'small',
            icon: look.value.icon,
            disabled: isDisabled.value,
            loading: props.loading,
            type: 'submit',
        }, {
            default: () => text.value,
            suffix: () => [
                look.value.suffixIcon ? h(STIcon, { name: look.value.suffixIcon, size: 'medium' }) : undefined,
                count.value ? h('span', { class: 'bubble' }, count.value) : undefined,
            ],
        });
    }

    const icon = look.value.shape === 'icon' ? look.value.icon : undefined;
    return h('button', {
        ...attrs,
        'class': [icon ? ['button icon navigation highlight', icon] : ['pill', look.value.color], 'st-view-action-button', attrs.class],
        'data-os': icon ? undefined : os,
        'type': 'submit',
        'disabled': isDisabled.value,
        'aria-busy': props.loading ? 'true' : undefined,
        'aria-label': icon ? text.value : undefined,
        onClick,
    }, [
        look.value.shape === 'pill' && look.value.icon ? h(STIcon, { name: look.value.icon, size: 'medium' }) : undefined,
        icon ? undefined : h('span', text.value),
        count.value ? h('span', { class: 'st-view-action-button-count' }, count.value) : undefined,
        props.loading ? h('span', { class: 'st-view-action-button-spinner' }, h(STSpinner)) : undefined,
    ]);
}

defineExpose({
    /** Whether the button cannot be used, also while the delay of a destructive action runs. */
    isDisabled,
});
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/glass' as *;

.st-view-action-button-delay {
    color: $color-gray-2;

    &.destructive {
        color: $color-error;
    }

    > .st-view-action-button {
        width: 100%;
    }
}

.st-view-action-button[aria-busy='true']:is(.icon, .pill) {
    position: relative;
    --st-spinner-color: currentColor;

    // Hidden instead of removed, so the button keeps its size
    > :not(.st-view-action-button-spinner),
    &.icon::before {
        opacity: 0;
    }
}

.st-view-action-button-spinner {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
}

// The text button in the navigation bar of iOS and Android, filled like the save button with an icon
.st-view-action-button.pill {
    --st-view-action-button-color: #{$color-primary};
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    background: var(--st-view-action-button-color);
    color: $color-primary-contrast;
    font-family: inherit;
    font-weight: $font-weight-semibold;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    &.destructive {
        --st-view-action-button-color: #{$color-error};
        color: white;
    }

    &:focus-visible {
        outline: 2px solid var(--st-view-action-button-color);
        outline-offset: 2px;
    }

    &:disabled {
        background: $color-gray-3;
        color: $color-gray-1;
        cursor: not-allowed;
    }

    // A glass capsule, as high as the icon buttons next to it
    &[data-os='iOS'] {
        height: 44px;
        padding: 0 16px;
        border-radius: 22px;
        font-size: 16px;
        @include ios-glass-shadow;
        transition: background-color 0.2s, transform 0.2s;

        &::after {
            @include ios-glass-rim;
        }

        // Less white in the rim on a color
        &:not(:disabled)::after {
            --glass-rim: calc(0.4 - var(--is-dark-mode, 0) * 0.1);
        }

        &:active:not(:disabled) {
            background: color-mix(in srgb, var(--st-view-action-button-color), white 14%);
            transform: scale(1.08);
        }
    }

    // The filled button of Material 3: lighter while pressed, with less round corners
    &[data-os='android'] {
        height: 40px;
        padding: 0 20px;
        border-radius: 20px;
        font-size: 17px;
        transition: background-color 0.2s, border-radius 0.2s;

        // An icon needs less room at its side than text
        &:has(> .icon:first-child) {
            padding-left: 16px;
        }

        &:active:not(:disabled) {
            background: color-mix(in srgb, var(--st-view-action-button-color), white 22%);
            border-radius: 10px;
        }
    }
}

.st-view-action-button-count {
    min-width: 20px;
    padding: 0 6px;
    box-sizing: border-box;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.25);
    font-size: 13px;
    line-height: 20px;
    text-align: center;
}
</style>
