<template>
    <div
        class="segmented-control"
        :data-size="size"
        :data-margin="margin"
        :role="items.length ? 'radiogroup' : undefined"
        :aria-label="items.length ? names.join(', ') : undefined"
    >
        <div
            v-for="(item, index) in items"
            :key="index"
            class="item"
            :class="{ selected: item === model }"
            role="radio"
            :aria-label="names[index]"
            :aria-checked="item === model"
            :aria-disabled="disabledItems.includes(item)"
            :tabindex="index === tabIndex ? 0 : -1"
            :title="icons && labels ? labels[index] : undefined"
            @mousedown="disabledItems.includes(item) && $event.preventDefault()"
            @keydown="onKeydown($event, index)"
            @click="selectItem(index)"
        >
            <span v-if="icons" class="icon small" :class="icons[index]" />
            <span v-else-if="counts" class="counted">
                <span class="text" :data-text="labels ? labels[index] : item" />
                <span class="count">{{ counts[index] }}</span>
            </span>
            <div v-else :data-text="labels ? labels[index] : item" />
        </div>
        <div
            v-if="selectedIndex >= 0"
            class="pointer"
            :style="{
                transform: pointerTransform
            }"
        >
            <div
                :style="{
                    width: 100 / items.length + '%',
                }"
            />
        </div>
    </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';

const model = defineModel<any>();

const props = withDefaults(defineProps<{
    items: any[];
    /** Compact menus use small (28 px). The default medium control is 38 px tall. */
    size?: 'small' | 'medium';
    /** `none` leaves the spacing to the parent. By default, the medium control has room below it. */
    margin?: 'default' | 'none';
    /** Values from items that cannot be selected. */
    disabledItems?: unknown[];
    labels?: string[] | null;
    /** Shown instead of the labels, which become the tooltips */
    icons?: string[] | null;
    /** A smaller gray number after each label, such as how many rows the item shows. Already formatted. Ignored with icons. */
    counts?: string[] | null;
}>(), {
    size: 'medium',
    margin: 'default',
    disabledItems: () => [],
    labels: null,
    icons: null,
    counts: null,
});

const names = computed(() => props.items.map((item, index) => {
    const label = props.labels?.[index] ?? String(item);
    return props.counts && !props.icons ? `${label} (${props.counts[index]})` : label;
}));
const selectedIndex = computed(() => props.items.indexOf(model.value));

const enabledIndices = computed(() => props.items.map((_, index) => index).filter(index => !props.disabledItems.includes(props.items[index])));
const tabIndex = computed(() => enabledIndices.value.includes(selectedIndex.value) ? selectedIndex.value : enabledIndices.value[0]);

const pointerTransform = computed(() => {
    const percentage = (selectedIndex.value / props.items.length) * 100;
    return 'translateX(' + percentage.toFixed(2) + '%)';
});

function selectItem(index: number) {
    if (enabledIndices.value.includes(index)) {
        model.value = props.items[index];
    }
}

function onKeydown(event: KeyboardEvent, index: number) {
    if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        selectItem(index);
        return;
    }

    let direction: number;
    switch (event.key) {
        case 'ArrowLeft':
        case 'ArrowUp':
            direction = -1;
            break;
        case 'ArrowRight':
        case 'ArrowDown':
            direction = 1;
            break;
        default:
            return;
    }
    event.preventDefault();
    const count = props.items.length;
    for (let step = 1; step <= count; step++) {
        const next = (index + step * direction + count) % count;
        if (enabledIndices.value.includes(next)) {
            const group = (event.currentTarget as HTMLElement).parentElement!;
            group.querySelectorAll<HTMLElement>('[role="radio"]')[next].focus();
            selectItem(next);
            return;
        }
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/scss/base/text-styles.scss';

$segmented-control-border-width: 1px;
$segmented-control-inner-height: calc(var(--segmented-control-height) - $segmented-control-border-width * 2);
$inner-radius: calc(var(--segmented-control-radius) - $segmented-control-border-width);

.segmented-control {
    --segmented-control-height: 38px;
    --segmented-control-radius: 11px;
    margin-bottom: 15px;
    user-select: none;
    -webkit-touch-callout: none;
    background: $color-background-shade-darker;
    padding: $segmented-control-border-width;
    border-radius: var(--segmented-control-radius);
    width: 100%;
    box-sizing: border-box;
    display: flex;
    position: relative;
    z-index: 0;
    overflow: hidden;
    @extend %style-button;
    font-weight: normal;
    height: var(--segmented-control-height);
    contain: strict;

    &[data-size='small'] {
        --segmented-control-height: 28px;
        --segmented-control-radius: 8px;
        margin-bottom: 0;
        font-size: 13px;

        & > .item > .counted > .count {
            font-size: 12px;
        }
    }

    &[data-margin='none'] {
        margin-bottom: 0;
    }

    & > .item {
        flex-grow: 1;
        height: $segmented-control-inner-height;
        padding: 0 10px;
        text-box-trim: trim-both;

        cursor: pointer;
        user-select: none;
        position: relative;
        touch-action: manipulation;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);

        &[aria-disabled="true"] {
            cursor: default;
            opacity: 0.5;
        }

        &:focus-visible {
            outline: 2px solid currentColor;
            outline-offset: -2px;
            border-radius: $inner-radius;
        }

        &::before {
            content: "";
            position: absolute;
            z-index: -10;
            top: 9px;
            bottom: 9px;
            left: calc(-1 * $segmented-control-border-width / 2);
            width: 2px;
            border-radius: 1px;
            background: $color-gray-2;
            opacity: 1;
            transition: opacity 0.2s;
        }

        &.selected,
        &:first-child,
        &.selected + div {
            &::before {
                opacity: 0;
            }
        }

        & > div {
            display: block;

            &::before {
                content: attr(data-text);
                position: absolute;
                left: 10px;
                right: 10px;
                top: 0;
                height: $segmented-control-inner-height;
                line-height: $segmented-control-inner-height;
                text-align: center;
                text-overflow: ellipsis;
                opacity: 1;
                overflow: hidden;
                white-space: nowrap;
                transition: opacity 0.2s;

                // Fixes bug on Safari (desktop) that causes the text to jump up and down during animation
                will-change: opacity;
            }

            &::after {
                content: attr(data-text);
                position: absolute;
                left: 10px;
                right: 10px;
                top: 0;
                height: $segmented-control-inner-height;
                line-height: $segmented-control-inner-height;
                text-align: center;
                text-overflow: ellipsis;
                font-weight: 600;
                overflow: hidden;
                white-space: nowrap;
                opacity: 0;
                transition: opacity 0.2s;

                // Fixes bug on Safari (desktop) that causes the text to jump up and down during animation
                will-change: opacity;
            }
        }

        & > .counted {
            // Out of the flow like the other labels, so every item keeps the same width
            position: absolute;
            left: 10px;
            right: 10px;
            top: 0;
            display: flex;
            align-items: baseline;
            justify-content: center;
            gap: 5px;
            height: $segmented-control-inner-height;
            line-height: $segmented-control-inner-height;
            white-space: nowrap;

            & > .text {
                display: grid;
                min-width: 0;

                // Both weights share one cell, so the number does not move when the weight changes
                &::before,
                &::after {
                    content: attr(data-text);
                    grid-area: 1 / 1;
                    overflow: hidden;
                    text-align: center;
                    text-overflow: ellipsis;
                    transition: opacity 0.2s;
                    will-change: opacity;
                }

                &::after {
                    font-weight: 600;
                    opacity: 0;
                }
            }

            & > .count {
                flex: none;
                color: $color-gray-text;
                font-size: 13px;
            }
        }

        &.selected > .counted > .text {
            &::before {
                opacity: 0;
            }
            &::after {
                opacity: 1;
            }
        }

        & > .icon {
            display: flex;
            height: $segmented-control-inner-height;
            margin: 0 auto;
            color: $color-gray-5;
            transition: color 0.2s;
        }

        &.selected > .icon {
            color: $color-dark;
        }

        &:active > div, &:active > .counted, &:active > .icon {
            opacity: 0.4;
        }

        // Animate font weight change
        &.selected > div {
            &::before {
                opacity: 0;
            }
            &::after {
                opacity: 1;
            }
        }
    }
    & > .pointer {
        // Width needs to be correct, because transformX will use percentages!
        position: absolute;
        top: $segmented-control-border-width;
        height: $segmented-control-inner-height;
        left: $segmented-control-border-width;
        right: $segmented-control-border-width;
        z-index: -1;
        pointer-events: none;

        transition: transform 0.25s ease;
        transform: translate(0, 0);
        will-change: transform;

        & > div {
            position: absolute;
            left: 0;
            top: 0;
            height: $segmented-control-inner-height;
            background: $color-background;
            border-radius: $inner-radius;
            border: $border-width solid $color-border;
            box-sizing: border-box;

            box-shadow: inset 0px 0.5px 1.4px 0.1px rgba(0, 0, 0, 0.02),
                0px 0px 0px 1px rgba(0, 0, 0, 0.02), // Smoothen border
                0px 0.7px 0.7px 0px rgba(0, 0, 0, 0.015),
                0px 1.4px 1.4px 0px rgba(0, 0, 0, calc(0.015 - 0.015 / 4)),
                0px 2.8px 2.8px 0px rgba(0, 0, 0, calc(0.015 - 0.015 / 4 - 0.015 / 4)),
                0 4px 16px 1px rgba(0, 0, 0, 0.03), 0 0px 20px 0 rgba(0, 0, 0, 0.02);

            box-shadow: inset 0px 0.5px 1.4px 0.1px rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0), 0.02),
                0px 0px 0px 1px rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0), 0.02), // Smoothen border
                0px 0.7px 0.7px 0px rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0),  0.015),
                0px 1.4px 1.4px 0px rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0),  calc(0.015 - 0.015 / 4)),
                0px 2.8px 2.8px 0px rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0),  calc(0.015 - 0.015 / 4 - 0.015 / 4)),
                0 4px 8px 1px rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0),  0.03), 0 0px 20px 0 rgba(var(--rgb-shadow, 0), var(--rgb-shadow, 0), var(--rgb-shadow, 0),  0.02);
        }
    }
}
</style>
