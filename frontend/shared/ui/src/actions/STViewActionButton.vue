<template>
    <STProgressOutline v-if="delay" class="st-view-action-button-delay" :class="look.color" :progress="progress" :radius="13">
        <component :is="button" />
    </STProgressOutline>
    <component :is="button" v-else />
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, h, onBeforeUnmount, ref, useAttrs, watch } from 'vue';
import STProgressOutline from '../feedback/STProgressOutline.vue';
import STSpinner from '../feedback/STSpinner.vue';
import { useNavigationBarStyle } from '../navigation/navigationBarStyle.ts';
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
    /** `large` is for a button with text at the bottom of the screen, instead of a floating toolbar: a capsule of the same height on iOS, the extended floating action button of Material 3 on Android. */
    size?: 'medium' | 'large';
    disabled?: boolean;
    /** Shows a spinner and does not submit. */
    loading?: boolean;
}>(), {
    size: 'medium',
    disabled: false,
    loading: false,
});

const $t = useTranslate();
const barStyle = useNavigationBarStyle();
const attrs = useAttrs();

const look = computed(() => getViewActionLook(props.action, props.placement));
const count = computed(() => ('count' in props.action ? props.action.count : undefined));
const text = computed(() => {
    switch (props.action.type) {
        case 'save': return $t('%1Op');
        case 'send': return $t('%1DC');
        case 'next': return props.action.text ?? $t('%16p');
        default: return props.action.text;
    }
});

const delay = computed(() => (props.action.type === 'confirm' ? props.action.delay : undefined));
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
        'data-bar-style': icon ? undefined : barStyle,
        'data-size': icon ? undefined : props.size,
        'type': 'submit',
        'disabled': isDisabled.value,
        'aria-busy': props.loading ? 'true' : undefined,
        'aria-label': icon ? text.value : undefined,
        onClick,
    }, [
        look.value.shape === 'pill' && look.value.icon ? h(STIcon, { name: look.value.icon, size: 'medium' }) : undefined,
        icon ? undefined : h('span', text.value),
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
    // Fills the toolbar of a small window, like a button without a delay
    @media (max-width: 600px) {
        flex-grow: 1;
    }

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

// The button with text in the navigation bar, filled like the save button with an icon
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
        outline: 2px solid;
        @include color-on-background(var(--st-view-action-button-color), outline-color);
        outline-offset: 2px;
    }

    &:disabled {
        background: $color-gray-3;
        color: $color-gray-1;
        cursor: not-allowed;
    }

    // A glass capsule, as high as the icon buttons next to it
    &[data-bar-style='iOS'] {
        height: 44px;
        padding: 0 16px;
        border-radius: 22px;
        font-size: 16px;
        @include ios-glass-shadow;
        transition: background-color 0.2s, transform 0.2s;

        &:has(> .icon:first-child) {
            padding-left: 13px;
        }

        &[data-size='large'] {
            height: 48px;
            border-radius: 24px;
        }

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
    &:not([data-bar-style='iOS']) {
        height: 40px;
        padding: 0 20px;
        border-radius: 20px;
        font-size: 17px;
        transition: background-color 0.2s, border-radius 0.2s;

        // An icon needs less room at its side than text
        &:has(> .icon:first-child) {
            padding-left: 16px;
        }

        &[data-size='large'] {
            height: 56px;
            padding: 0 20px 0 16px;
            border-radius: 16px;
            box-shadow:
                0 1px 2px 0 rgba(0, 0, 0, 0.2),
                0 3px 8px 1px rgba(0, 0, 0, 0.12);

            &:not(:has(> .icon:first-child)) {
                padding-left: 20px;
            }
        }

        @media (hover: hover) {
            &:hover:not(:disabled, :active) {
                background: color-mix(in srgb, var(--st-view-action-button-color), white 12%);
            }
        }

        &:active:not(:disabled) {
            background: color-mix(in srgb, var(--st-view-action-button-color), white 22%);
            border-radius: 10px;

            &[data-size='large'] {
                border-radius: 16px;
            }
        }
    }
}

// The icon buttons of the navigation bar have no ring or hover box of their own while filled. The class is repeated to
// win from the background in buttons.scss.
header[data-bar-style='android'] .st-view-action-button.st-view-action-button.button.icon.highlight {
    &:focus-visible {
        @include focus-outline;
        outline-offset: 2px;
    }

    @media (hover: hover) {
        &:hover:not(:disabled, :active) {
            opacity: 1;
            background: color-mix(in srgb, #{$color-primary}, white 12%);
        }
    }
}
</style>
