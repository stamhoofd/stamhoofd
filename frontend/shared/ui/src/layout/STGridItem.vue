<template>
    <component
        :is="dynamicElementName"
        v-bind="$attrs"
        ref="root"
        class="st-grid-item"
        :class="[{
            selectable,
            rightClickable,
            hoverable,
            disabled,
            button: dynamicElementName === 'button'
        }, $attrs.class]"
        :type="dynamicElementName === 'button' ? 'button' : undefined"
        @click="emit('click', $event)"
        @contextmenu="onContext"
    >
        <div v-if="$slots.left" class="left">
            <slot name="left" />
        </div>
        <div v-if="$slots.default" class="middle">
            <slot />
        </div>
        <div v-if="$slots.middleRight" class="middle-right">
            <slot name="middleRight" />
        </div>
        <div v-if="$slots.right" class="right">
            <slot name="right" />
        </div>
        <div v-if="showArrow" class="arrow">
            <STListItemArrow />
        </div>
        <div v-if="$slots.footer" class="footer">
            <slot name="footer" />
        </div>

        <div class="line" />
    </component>
</template>

<script setup lang="ts">
import type { AnchorHTMLAttributes, LabelHTMLAttributes } from 'vue';
import { computed, useTemplateRef } from 'vue';
import STListItemArrow from './STListItemArrow.vue';

/** Attributes of the rendered element. Vue cannot derive these because `elementName` is dynamic. */
type ElementAttributes = Pick<AnchorHTMLAttributes, 'href' | 'target' | 'rel'> & Pick<LabelHTMLAttributes, 'for'>;

type ContextmenuListener = (event: MouseEvent) => void;

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(
    defineProps<{
        /** The element of the row. Use `label` for a row with a checkbox or radio in the left slot. */
        elementName?: string;
        /** Changes the default article to a button when enabled and not disabled; explicit elementName values are preserved. */
        selectable?: boolean;
        disabled?: boolean;
        /** An arrow at the end of a row that opens a next view. It has its own column, so the right column stays aligned with rows without an arrow. */
        showArrow?: boolean;
        /**
         * Listener of `@contextmenu`. A prop and not an emit, so the row knows whether it has a listener: only then
         * it shows the pressed state on a right click. Vue passes an array when several listeners are merged.
         */
        onContextmenu?: ContextmenuListener | ContextmenuListener[];
    } & /* @vue-ignore */ ElementAttributes>(),
    {
        elementName: 'article',
        selectable: false,
        disabled: false,
        showArrow: false,
        onContextmenu: undefined,
    },
);

defineSlots<{
    /** The main column, which takes the remaining width: the title and description of the row. */
    default?(): any;
    /** The first column, such as an STThumbnail, checkbox or radio. */
    left?(): any;
    /** The column before the right column, such as a quantity or a unit price. */
    middleRight?(): any;
    /** The last column, such as a price or a button. */
    right?(): any;
    /** Below the other columns, over their full width without the left column, like the footer of STListItem. */
    footer?(): any;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();

const dynamicElementName = computed(() => (props.elementName === 'article' && props.selectable && !props.disabled) ? 'button' : props.elementName);
const hoverable = computed(() => dynamicElementName.value === 'button' || dynamicElementName.value === 'label');
const root = useTemplateRef<HTMLElement>('root');

const rightClickable = computed(() => !!props.onContextmenu);

function onContext(event: MouseEvent) {
    if (root.value) {
        const target = root.value;
        target.classList.add('right-click');

        window.setTimeout(() => {
            target.classList.remove('right-click');
        }, 250);
    }

    for (const listener of [props.onContextmenu ?? []].flat()) {
        listener(event);
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables" as *;
@use "@stamhoofd/scss/base/text-styles" as *;

a.st-grid-item {
    &,
    &:hover,
    &:active,
    &:visited,
    &:link {
        color: inherit;
        text-decoration: inherit;
    }
}

button.st-grid-item {
    text-align: inherit;
}

.st-grid-item {
    @extend %style-normal;
    display: grid;
    grid-column: start / end;
    grid-template-columns: subgrid;
    gap: 0;
    z-index: 1;

    &.header {
        font-weight: $font-weight-semibold;
    }

    &.selected {
        @include color-on-background($color-primary);
    }

    > .left {
        grid-row: 1;
        grid-column: 2;
        padding-right: var(--st-grid-horizontal-gap, 15px);
    }

    > .middle {
        grid-row: 1;
        grid-column: 3;
        padding-right: var(--st-grid-horizontal-gap, 15px);

        > .option {
            margin-top: 7px;
        }
    }

    > .middle-right {
        grid-row: 1;
        grid-column: 4;
        padding-right: var(--st-grid-horizontal-gap, 15px);

        > .style-price-base {
            text-align: right;
        }
    }

    > .right {
        grid-row: 1;
        grid-column: 5;
    }

    > .arrow {
        grid-row: 1;
        grid-column: 6;
        display: flex;
        align-items: center;
        padding-left: 5px;
        // On the line of the price, also in a row with a long description
        height: 20px;
    }

    &.right-stack {
        > .middle-right {
            align-self: center;
        }

        > .right {
            align-self: center;
        }
    }

    &.price-grid {
        > .middle-right {
            text-align: right;
        }

        > .right {
            text-align: right;
        }

        // Increase margin between middle-right and right on larger displays
        @media (min-width: 600px) {
            > .middle-right {
                padding-right: 60px;
            }
        }
    }

    > .line {
        border: 0;
        outline: 0;
        grid-column: line-start / line-end;
        grid-row: 1;
        height: $border-width-thin;
        background: $color-border;
        position: relative;
        align-self: end;

        margin-bottom: calc(-1 * var(--st-list-padding, 15px));
    }

    > .footer {
        grid-row: 2;
        grid-column: 3 / 7;
        min-width: 0;
        padding-top: 10px;

        ~ .line {
            grid-row: 2;
        }
    }

    &:last-child, &.no-border {
        > .line {
            display: none;
        }
    }

    &.selectable:not(.is-dragging) {
        touch-action: manipulation;
        user-select: none;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        cursor: pointer;
    }

    &.selectable:not(.is-dragging), &.rightClickable {
        overflow: visible;
        position: relative;

        &:after {
            // This is the hover layer
            content: '';
            position: absolute;
            top: calc(-1 * var(--st-list-padding, 15px));
            left: 0;
            right: 0;
            bottom: calc(-1 * var(--st-list-padding, 15px));
            background: $color-primary-lighter;
            z-index: -3;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.1s;
        }

        &:before {
            // This is the click layer
            content: '';
            position: absolute;
            top: calc(-1 * var(--st-list-padding, 15px));
            left: 0;
            right: 0;
            bottom: calc(-1 * var(--st-list-padding, 15px));
            background: $color-primary-light;
            z-index: -1;
            opacity: 0;
            pointer-events: none;

            // Slow fade out
            transition: opacity 0.4s 0.1s;
        }

        @media (pointer: fine) {
            &.hoverable:hover {
                &:after {
                    opacity: 1;
                    transition: none;
                }

                &:has(button:hover), &:has(select:hover), &:has(textarea:hover), &:has(input:not([type=radio]):not([type=checkbox]):hover), &:has(label:hover), &:has(.input:hover) {
                    // Skip hover
                    &:after {
                        opacity: 0;
                    }
                }
            }
        }
    }

    // Primary focus ring, like STTableRow, inside the hover layer
    &.selectable:not(.is-dragging):focus-visible:after {
        opacity: 1;
        transition: none;
        @include focus-outline;
        outline-offset: -2px;
    }

    &.selectable:not(.is-dragging):active, &.hoverable:active, &.rightClickable.right-click, &.rightClickable.open-context-menu {
        &:before {
            opacity: 1;
            transition: none;
        }

        &:has(button:active), &:has(select:active), &:has(label:active), &:has(textarea:active), &:has(input:not([type=radio]):not([type=checkbox]):active), &:has(.input:active) {
            &:before {
                opacity: 0;
            }
        }
    }
}
</style>
