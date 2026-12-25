<template>
    <nav class="st-steps" :class="{ 'has-left': !!$slots.left, faded: hideSteps }">
        <div v-if="$slots.left" class="left">
            <slot name="left" />
        </div>
        <div ref="container" class="steps">
            <!-- Always rendered, so we can measure whether all titles fit -->
            <div ref="titlesElement" class="titles" :class="{ hidden: compact }" :aria-hidden="compact ? 'true' : undefined">
                <component
                    :is="isClickable(index) ? 'button' : 'span'"
                    v-for="(title, index) in titles"
                    :key="index"
                    :type="isClickable(index) ? 'button' : undefined"
                    class="button text"
                    :class="{ done: index < current, current: index === current }"
                    :aria-current="index === current ? 'step' : undefined"
                    :tabindex="isClickable(index) && compact ? -1 : undefined"
                    @click="isClickable(index) ? emit('select', index) : undefined"
                >
                    <span v-if="index < current" class="icon success" />
                    <span v-else class="step-number" aria-hidden="true">
                        <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9.25" /></svg>
                        <span>{{ index + 1 }}</span>
                    </span>
                    <span class="title">{{ title }}</span>
                </component>
            </div>
            <div v-if="compact" class="compact" @pointerenter="onPointerEnter" @pointerleave="onPointerLeave">
                <!-- With the popovertarget, a press on the button doesn't already close the menu before its click -->
                <button v-if="native" ref="compactButton" class="button text" type="button" v-bind="{ popovertarget: menuId }" :aria-expanded="open" data-testid="steps-compact" @click.prevent="onClick">
                    {{ compactText }}
                </button>
                <span v-else class="button text" data-testid="steps-compact">{{ compactText }}</span>
                <!-- A child of the hovered element, so moving the mouse into the menu keeps it open -->
                <div v-if="native" :id="menuId" ref="menu" class="menu" popover="auto" role="group" :aria-label="compactText" data-testid="steps-menu" @toggle="open = $event.newState === 'open'">
                    <component
                        :is="isClickable(index) ? 'button' : 'div'"
                        v-for="(title, index) in titles"
                        :key="index"
                        :type="isClickable(index) ? 'button' : undefined"
                        class="context-menu-item"
                        :class="{ 'current': index === current, 'disable-active': !isClickable(index) }"
                        :aria-current="index === current ? 'step' : undefined"
                        @click="isClickable(index) ? selectFromMenu(index) : undefined"
                    >
                        <span class="left">
                            <span v-if="index < current" class="icon success" />
                            <span v-else class="step-number" aria-hidden="true">
                                <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9.25" /></svg>
                                <span>{{ index + 1 }}</span>
                            </span>
                        </span>
                        <span class="middle">{{ title }}</span>
                    </component>
                </div>
            </div>
        </div>

        <div class="bar" role="progressbar" :aria-label="compactText" :aria-valuenow="percentage" aria-valuemin="0" aria-valuemax="100">
            <span :style="{ width: percentage + '%' }" />
        </div>
    </nav>
</template>

<script lang="ts" setup>
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue';
import { useElementSize } from '../hooks/useElementSize.ts';

const props = defineProps<{
    /** Short, translated name of every step, in order. */
    titles: string[];
    /** Index of the current step in titles. */
    current: number;
    /** Whether the next step can be clicked. Previous steps always can. */
    canContinue?: boolean;
    /** Fades out the steps and the progress bar, the left slot stays visible. */
    hideSteps?: boolean;
}>();

const emit = defineEmits<{
    /** A previous step or the next step was clicked. */
    select: [index: number];
}>();

defineSlots<{
    /** Before the steps, for a logo of 28 by 28 pixels. */
    left?: () => unknown;
}>();

const $t = useTranslate();

function isClickable(index: number) {
    return index < props.current || (props.canContinue && index === props.current + 1);
}

const percentage = computed(() => Math.round((props.current + 1) / props.titles.length * 100));
const compactText = computed(() => $t('%1WP', { current: (props.current + 1).toString(), total: props.titles.length.toString() }));

const { width: containerWidth } = useElementSize(useTemplateRef<HTMLElement>('container'));
const { width: titlesWidth } = useElementSize(useTemplateRef<HTMLElement>('titlesElement'));
const compact = computed(() => titlesWidth.value > containerWidth.value);

// Without room for the titles, a menu lists the steps. It never takes the focus, so it doesn't interrupt typing.
// Older browsers without popovers only show the number of the step.
const native = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
const menuId = useId();
const compactButton = useTemplateRef<HTMLElement>('compactButton');
const menu = useTemplateRef<HTMLElement>('menu');
const open = ref(false);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

/** Time to move the mouse from the button to the menu. */
const closeDelay = 200;
const windowMargin = 8;

function show() {
    clearTimeout(closeTimer);
    const panel = menu.value;
    const button = compactButton.value;
    if (!panel || !button || panel.matches(':popover-open')) {
        return;
    }
    panel.showPopover();
    const { left, width, bottom } = button.getBoundingClientRect();
    const centered = left + (width - panel.offsetWidth) / 2;
    panel.style.left = Math.max(windowMargin, Math.min(centered, window.innerWidth - panel.offsetWidth - windowMargin)) + 'px';
    panel.style.top = bottom + 'px';
}

/** A mouse already opened the menu by hovering the button. Not every browser tells in a click that it is from a mouse. */
let isHovered = false;

function onClick(event: MouseEvent) {
    // A click with the keyboard has no detail
    if (open.value && (!isHovered || event.detail === 0)) {
        menu.value?.hidePopover();
    } else {
        show();
    }
}

function onPointerEnter(event: PointerEvent) {
    // A touch opens the menu with its click
    if (event.pointerType === 'mouse') {
        isHovered = true;
        show();
    }
}

function onPointerLeave(event: PointerEvent) {
    if (event.pointerType === 'mouse') {
        isHovered = false;
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => menu.value?.hidePopover(), closeDelay);
    }
}

/** Only closes the menu, not the popup around the steps. The focus can be anywhere, because the menu doesn't take it. */
function onEscape(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        event.preventDefault();
        menu.value?.hidePopover();
    }
}

watch(open, (isOpen) => {
    if (isOpen) {
        document.addEventListener('keydown', onEscape, { capture: true });
    } else {
        document.removeEventListener('keydown', onEscape, { capture: true });
    }
});

// The events of the menu and its button don't reach us anymore when they are removed
watch(compact, () => {
    open.value = false;
    isHovered = false;
});

onBeforeUnmount(() => {
    clearTimeout(closeTimer);
    document.removeEventListener('keydown', onEscape, { capture: true });
});

async function selectFromMenu(index: number) {
    menu.value?.hidePopover();
    await nextTick();
    emit('select', index);
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '../overlays/context-menu.scss' as menu;

.st-steps {
    position: relative;
    box-sizing: border-box;
    padding: 0 max(var(--st-horizontal-padding, 40px), var(--st-safe-area-right, 0px)) 0 max(var(--st-horizontal-padding, 40px), var(--st-safe-area-left, 0px));
    display: flex;
    // The progress bar is pinned to the top, the steps sit at the bottom
    align-items: flex-end;
    gap: 15px;

    > .left {
        flex-shrink: 0;
        width: 28px;
        height: 28px;
        margin-bottom: 3px;
    }

    // Keeps the steps centered on the page
    &.has-left::after {
        content: '';
        flex-shrink: 0;
        width: 28px;
    }

    > .steps {
        position: relative;
        flex-grow: 1;
        min-width: 0;
        display: flex;
        justify-content: center;
        // Only horizontally: descenders and the touch area of the buttons stay visible
        overflow-x: clip;
    }

    > .steps, > .bar {
        transition: opacity var(--navigation-transition-duration, 300ms), visibility var(--navigation-transition-duration, 300ms);
    }

    // Hidden after fading out, so the steps can't be clicked or focused
    &.faded > .steps, &.faded > .bar {
        opacity: 0;
        visibility: hidden;
    }

    > .steps > .titles {
        display: flex;
        align-items: center;
        gap: 32px;
        width: max-content;

        &.hidden {
            position: absolute;
            visibility: hidden;
        }

        > .button.text {
            color: $color-gray-text;

            &.done {
                color: $color-dark;
            }

            &.current {
                @include color-on-background($color-primary);
            }

            > .step-number {
                margin-right: 7px;
            }
        }
    }

    .compact > .button.text {
        color: $color-dark;
    }

    .menu {
        @include menu.panel;

        inset: auto;
        margin: 0;

        .context-menu-item {
            &.disable-active {
                color: $color-gray-text;
                cursor: default;
            }

            &.current {
                @include color-on-background($color-primary);
            }

            &:not(.disable-active):hover {
                background: $color-primary;
                color: $color-primary-contrast;
            }

            &:focus-visible {
                outline: 2px solid currentColor;
                outline-offset: -2px;
            }

            // The success icon is wider than the numbers
            > .left {
                display: flex;
                justify-content: center;
                width: 20px;
            }
        }
    }

    // An svg circle stays smooth at every zoom level, unlike a rounded border
    .step-number {
        flex-shrink: 0;
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        font-size: 11px;
        font-weight: $font-weight-semibold;
        line-height: 1;
        font-variant-numeric: tabular-nums;

        > * {
            grid-area: 1 / 1;
        }

        > svg {
            width: 100%;
            height: 100%;
            fill: none;
            stroke: currentColor;
            stroke-width: 1.5;
        }
    }

    > .bar {
        position: absolute;
        left: 0;
        right: 0;
        top: 0;
        height: 2px;
        background: $color-border;

        > span {
            display: block;
            height: 100%;
            @include color-on-background($color-primary, background-color);
            border-radius: 0 3px 3px 0;
            transition: width 300ms;
        }
    }
}
</style>
