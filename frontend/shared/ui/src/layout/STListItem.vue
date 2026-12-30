<template>
    <component
        :is="dynamicElementName"
        class="st-list-item"
        :class="[{
            selectable,
            hoverable,
            disabled,
            pressable: pressed !== undefined,
            button: dynamicElementName === 'button',
            'left-center': leftAlign === 'center',
            'right-stack': rightLayout === 'stack',
            'right-top': rightAlign === 'top',
            'text-top': textAlign === 'top',
            'smartphone-inline-left': smartphoneLeft === 'inline'
        }, $attrs.class]"
        :type="dynamicElementName === 'button' ? 'button' : undefined"
        :data-pressed="pressed ? '' : undefined"
        v-bind="$attrs"
        @click="onClick"
        @contextmenu="$emit('contextmenu', $event)"
    >
        <div v-if="$slots.left" class="left">
            <slot name="left" />
        </div>
        <div class="main">
            <div>
                <div class="middle">
                    <slot />
                </div>
                <div class="right">
                    <slot name="right" />
                </div>
            </div>
            <div v-if="$slots.footer" class="footer">
                <slot name="footer" />
            </div>
            <hr>
        </div>
    </component>
</template>

<script setup lang="ts">
import type { AnchorHTMLAttributes, HTMLAttributes, LabelHTMLAttributes } from 'vue';
import { computed, getCurrentInstance } from 'vue';

/** Attributes of the rendered element. Vue cannot derive these because `elementName` is dynamic. */
type ElementAttributes = Pick<AnchorHTMLAttributes, 'href' | 'target' | 'rel'> & Pick<LabelHTMLAttributes, 'for'> & Pick<HTMLAttributes, 'onPointerdown'>;

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(
    // props
    defineProps<{
        elementName?: string;
        /** Changes the default article to a button when enabled and not disabled; explicit elementName values are preserved. */
        selectable?: boolean;
        disabled?: boolean;
        /**
         * For a row that is not selectable as a whole but tracks its own pressed state, such as with `usePressed`: shows
         * the pressed state of a selectable row (a darker background that fades out) while true. Leave it out for rows
         * without a pressed state: `false` still adds the background, so it can fade out.
         */
        pressed?: boolean;
        /** Where the left slot sits next to the text: at the top beside the first line, or centered in the row, such as a thumbnail or illustration. */
        leftAlign?: 'top' | 'center';
        /** Stack places the items of the right slot side by side with space between them, such as a tag, a button and an arrow. */
        rightLayout?: 'default' | 'stack';
        /** Where the right slot sits next to the text: centered, or at the top beside the first line, such as a menu button in a high row. */
        rightAlign?: 'top' | 'center';
        /** Where the text sits next to a higher right slot: centered, or at the top, so a title stays next to the first line of the right slot. */
        textAlign?: 'top' | 'center';
        /** On a phone, inline places a large STThumbnail before the STListItemTitle (the first element), so what follows the title gets the full width. */
        smartphoneLeft?: 'beside' | 'inline';
    } & /* @vue-ignore */ ElementAttributes>(),
    // default values
    {
        elementName: 'article',
        selectable: false,
        disabled: false,
        pressed: undefined,
        leftAlign: 'top',
        rightLayout: 'default',
        rightAlign: 'center',
        textAlign: 'center',
        smartphoneLeft: 'beside',
    },
);

const dynamicElementName = computed(() => (props.elementName === 'article' && props.selectable && !props.disabled) ? 'button' : props.elementName);
const hoverable = computed(() => dynamicElementName.value === 'button' || dynamicElementName.value === 'label');
defineSlots<{
    default?(): any;
    left?(): any;
    right?(): any;
    /** Below the text and the right slot, over the full width of the row. On a phone with `smartphone-wrap`, it stays below the right slot. */
    footer?(): any;
}>();

const emit = defineEmits(['click', 'contextmenu']);
const instance = getCurrentInstance();

function onClick(event: Event) {
    const isDragging = instance?.proxy?.$parent?.$parent?.$el?.className?.indexOf('is-dragging') >= 0;
    if (isDragging) {
        console.log('canceled list item click because of drag');
        return;
    }
    emit('click', event);
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables" as *;
@use "@stamhoofd/scss/base/text-styles" as *;

// The row spaces the parts of its footer. With a low specificity, so a part with its own spacing keeps it.
:where(.st-list-item > .main) > .footer > * + * {
    margin-top: 10px;
}

a.st-list-item {
  &,
  &:hover,
  &:active,
  &:visited,
  &:link {
    color: inherit;
    text-decoration: inherit;
  }
}

button.st-list-item {
  text-align: inherit;
}

.st-list-item {
    --custom-st-horizontal-padding: max(15px, var(--st-horizontal-padding, 15px));
    --added-st-horizontal-padding: calc(var(--custom-st-horizontal-padding) - var(--st-horizontal-padding, 15px));
    padding-left: var(--st-horizontal-padding, 15px);
    padding-right: 0;
    padding-right: var(--st-horizontal-padding, 15px);
    margin: 0;
    display: flex !important;
    flex-direction: row;
    align-items: stretch;
    width: 100%; // fix for buttons
    box-sizing: border-box;
    contain: layoout style;
    position: relative;
    z-index: 1;

    @extend %style-normal;

    &.selected {
        @include color-on-background($color-primary);
    }

    > .left {
        flex-shrink: 0;

        padding-top: var(--st-list-padding-top, var(--st-list-padding, 15px));
        padding-right: 15px;
        padding-bottom: var(--st-list-padding-bottom, var(--st-list-padding, 15px));
        min-width: 0; // flexbox disable becoming bigger than parent

        &:empty {
            display: none;
        }
    }

    &.left-center {
        > .left {
            display: flex;
            flex-direction: row;
            align-items: center;
        }
    }

    &.right-small {
        > .main > div > .right {
            @extend %style-description-small;
            text-align: right;
            padding-left: 10px;
        }
    }

    &.right-top {
        > .main > div > .right {
            align-self: flex-start;
        }
    }

    &.text-top {
        > .main > div > .middle {
            align-self: flex-start;
        }
    }

    &.right-description {
        > .main > div > .right {
            @extend %style-description;
            text-align: right;
            flex-shrink: 10;
            padding-left: 15px;
        }
    }

    &.right-price {
        > .main > div > .right {
            @extend %style-description;
            text-align: right;
            flex-shrink: 0;
            padding-left: 15px;
        }
    }

    &.right-description.wrap {
        > .main > div > .right {
            white-space: pre-wrap;
        }
    }

    &.right-stack {
        .right {
            display: flex;
            flex-direction: row;
            align-items: center;
            > * {
                margin: 0 5px;

                &:last-child {
                margin-right: 0;
                }

                &:first-child {
                margin-left: 0;
                }
            }

            // For legacy .button markup in the right slot: remove once these rows use STButton (STA-1905)
            > .button {
                margin: -5px 5px;

                &:last-child {
                margin-right: 0;
                }

                &:first-child {
                margin-left: 0;
                }
            }
        }

        &.no-margin {
            .right {
                > * {
                margin: 0;
                }

                // Legacy .button markup (STA-1905)
                > .button {
                margin: -5px 0;
                }
            }
        }
    }

    &.no-padding {
        > .main > div > .middle {
            padding: 0 !important;
        }

        > .main > div > .right {
            padding: 0 !important;
        }
    }

    > .main {
        flex-grow: 1;

        // Make sure the hr drops to the bottom if the left is longer
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-width: 0; // flexbox disable becoming bigger than parent

        > div {
            display: flex;
            flex-direction: row;
            align-items: center;
            flex-grow: 1;

            > .middle {
                padding-top: var(--st-list-padding-top, var(--st-list-padding, 15px));
                padding-bottom: var(--st-list-padding-bottom, var(--st-list-padding, 15px));
                flex-grow: 1;
                min-width: 0; // flexbox disable becoming bigger than parent

                > .option {
                    margin-top: 7px
                }
            }

            > .right {
                margin-left: auto;
                min-width: 0; // flexbox disable becoming bigger than parent
                flex-shrink: 0;

                padding-top: var(--st-list-padding-top, var(--st-list-padding, 15px));
                padding-bottom: var(--st-list-padding-bottom, var(--st-list-padding, 15px));
                padding-left: 15px;

                &:empty {
                display: none;
                }
            }
        }

        > .footer {
            display: block;
            flex-grow: 0;
            min-width: 0;
            padding-bottom: var(--st-list-padding-bottom, var(--st-list-padding, 15px));
        }

        > hr {
            border: 0;
            outline: 0;
            height: $border-width-thin;
            width: 100%;
            background: $color-border-lighter;
            border-radius: $border-width-thin/2;
            margin: 0;
            margin-right: calc(-1 * var(--custom-st-horizontal-padding, 15px));
            z-index: -2;

            // Increase width + horizontal padding
            padding-right: var(--custom-st-horizontal-padding, 15px);
        }
    }

    // Wrap on smartphones (because content is too long)
    &.smartphone-wrap {
        @media (max-width: 450px) {
            > .main > div {
                display: block;

                > .middle {
                    padding-right: var(--custom-st-horizontal-padding, 15px);
                    padding-bottom: 0px;
                }

                > .right {
                    text-align: start;
                    padding-left: 0px;
                    padding-top: 5px;
                    padding-bottom: 15px;
                }
            }
        }
    }

    &.smartphone-wrap-left {
        @media (max-width: 350px) {
            display: block !important;

            > .left {
                padding-top: var(--st-list-padding, 15px);
                padding-right: 0;
                padding-bottom: 0;
            }
        }
    }

    // A large STThumbnail is 36 px
    &.smartphone-inline-left {
        @media (max-width: 450px) {
            > .left {
                position: absolute;
                top: var(--st-list-padding-top, var(--st-list-padding, 15px));
                left: var(--st-horizontal-padding, 15px);
                padding: 0;
            }

            > .left + .main > div > .middle > :first-child {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                align-content: center;
                box-sizing: border-box;
                min-height: var(--block-width, 36px);
                // Room for the badge of the thumbnail
                margin-bottom: 14px;
                padding: 0 0 0 calc(var(--block-width, 36px) + 12px);
            }
        }
    }

    &.full-border {
        position: relative;

        > .main > hr {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
        }
    }

    &:last-child,
    &.no-border {
        > .main > hr {
            display: none;
        }
    }

    &.disabled {
        opacity: 0.5;
    }

    // A row that is not selectable as a whole, such as STCheckboxListItem, shows the click layer while pressed is true
    &.selectable:not(.is-dragging),
    &.pressable {
        &:before {
            // This is the click layer
            content: '';
            position: absolute;
            top: -2px;
            left: calc(-1 * var(--added-st-horizontal-padding, 0px));
            right: calc(-1 * var(--added-st-horizontal-padding, 0px));
            bottom: -2px;
            background: var(--color-current-background-shade-darker, #{$color-background-shade-darker});
            z-index: -1;
            opacity: 0;
            pointer-events: none;
            border-radius: min($border-radius, var(--added-st-horizontal-padding, 0px));

            // Slow fade out
            transition: opacity 0.4s 0.1s;
        }
    }

    &.pressable[data-pressed]:before {
        opacity: 1;
        transition: none;
    }

    &.selectable:not(.is-dragging) {
        touch-action: manipulation;
        user-select: none;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        cursor: pointer;
        overflow: visible;

        &:after {
            // This is the hover layer
            content: '';
            position: absolute;
            top: -1px;
            left: calc(-1 * var(--added-st-horizontal-padding, 0px));
            right: calc(-1 * var(--added-st-horizontal-padding, 0px));
            bottom: 1px;
            background: var(--color-current-background-shade, #{$color-background-shade});
            z-index: -3;
            opacity: 0;
            pointer-events: none;
            border-radius: min($border-radius, var(--added-st-horizontal-padding, 0px));

            transition: opacity 0.1s;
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

        &:active, &.hoverable:active, &.active, &.open-context-menu {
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

    // The ghost of a row while it is dragged in a draggable STList (its ghostClass): only the empty space shows where the row will drop
    &.is-dragging {
        .middle, .right, .left {
            visibility: hidden;
        }
    }

    &.sortable-chosen {
        transition: none;
        background: $color-background-shade-darker;
        background: var(--color-current-background-shade-darker, $color-background-shade-darker);
    }

    &.sortable-chosen.is-dragging {
        touch-action: manipulation;
        user-select: none;
        transition: background-color 0.2s 0.1s;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        cursor: pointer;

        transition: none;
        background: none;
    }
}
</style>
