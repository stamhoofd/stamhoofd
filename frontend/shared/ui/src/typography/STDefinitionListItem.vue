<template>
    <div v-if="hasValue() || placeholder" class="st-definition-list-item" :data-size="list.size" :data-layout="layout ?? list.layout" :data-selectable="interactive ? '' : undefined">
        <dt :id="labelId">
            <STIcon v-if="icon" class="st-definition-list-item-label-icon" :name="icon" size="small" />
            <span class="st-definition-list-item-label">{{ label }}</span>
        </dt>
        <dd>
            <div class="st-definition-list-item-content">
                <component
                    :is="href ? 'a' : 'button'"
                    v-if="interactive"
                    class="st-definition-list-item-value st-definition-list-item-action"
                    :type="href ? undefined : 'button'"
                    :href="href"
                    :target="href && arrow === 'external' ? '_blank' : undefined"
                    :rel="href && arrow === 'external' ? 'noopener' : undefined"
                    :aria-labelledby="`${labelId} ${valueId}`"
                    :aria-haspopup="arrow === 'down' ? 'menu' : undefined"
                    @click="emit('click', $event)"
                >
                    <span :id="valueId" :class="{ 'st-definition-list-item-text': !$slots.default, 'st-definition-list-item-placeholder': !hasValue() }"><slot>{{ textValue || placeholder }}</slot></span>
                </component>
                <div v-else-if="$slots.default" class="st-definition-list-item-value">
                    <slot />
                </div>
                <div v-else-if="!hasValue()" class="st-definition-list-item-value st-definition-list-item-placeholder">
                    {{ placeholder }}
                </div>
                <template v-else>
                    <div v-for="(item, index) of values" :key="index" class="st-definition-list-item-value" :class="{ 'st-definition-list-item-several': values.length > 1 }">
                        <STCopyable v-if="copyable" class="st-definition-list-item-text" show-icon :value="item.value">
                            {{ item.value }}
                        </STCopyable>
                        <span v-else class="st-definition-list-item-text">{{ item.value }}</span>
                        <div v-if="item.description" class="st-definition-list-item-description">
                            {{ item.description }}
                        </div>
                    </div>
                </template>
                <span v-if="$slots.suffix" class="st-definition-list-item-suffix"><slot name="suffix" /></span>
                <div v-if="description" class="st-definition-list-item-description" :class="{ 'st-definition-list-item-truncated': truncateDescription }">
                    {{ description }}
                </div>
                <slot name="footer" />
            </div>
            <div v-if="$slots.actions" class="st-definition-list-item-actions">
                <slot name="actions" />
            </div>
            <STIcon v-if="variant" class="st-definition-list-item-variant-icon" :name="variant" size="small" :variant="variant" :label="variantLabel" />
            <div v-if="$slots.right" class="st-definition-list-item-right">
                <slot name="right" />
            </div>
            <STIcon v-if="interactive" class="st-definition-list-item-arrow" :name="arrowIcon" :size="arrow === 'external' ? 'medium' : 'large'" />
        </dd>
    </div>
</template>

<script setup lang="ts">
import { computed, useId, useSlots } from 'vue';
import STCopyable from './STCopyable.vue';
import STIcon from './STIcon.vue';
import { useDefinitionList } from './useDefinitionList.ts';

type DefinitionValue = string | {
    value: string;
    /** Gray text below this value. */
    description?: string | null;
};

const props = withDefaults(defineProps<{
    /** Already translated name of the value, in sentence case. */
    label: string;
    /**
     * The value as text, or a list of values below each other, such as several email addresses. Line breaks are
     * preserved. Use the default slot for other content, such as an STPrice. The row is not shown without a value,
     * default slot or placeholder.
     */
    value?: string | DefinitionValue[] | null;
    /** Already translated gray text when there is no value and its absence matters, such as `Niet ingevuld`. */
    placeholder?: string;
    /** Already translated gray text below the value. Line breaks are preserved. */
    description?: string | null;
    /**
     * Cuts off a description that does not fit on one line. For a long word that the row shows in full once it opens, such
     * as an email address: otherwise it places all the labels of a narrow list above their values.
     */
    truncateDescription?: boolean;
    /** Decorative icon before the label, hidden in a list narrower than 400 px. Only in the first list below the title of a view: there either all rows have one or none. */
    icon?: string;
    /** Copies each value with a click, for what people paste elsewhere: an IBAN, reference, email address, phone number or address. */
    copyable?: boolean;
    /** Overrides the layout of the list for this row, such as a long note between short values. */
    layout?: 'default' | 'stacked';
    /** A problem with this value: adds an icon at the end of the row. The description can explain the problem. */
    variant?: 'warning' | 'error';
    /** Already translated description of the problem for screen readers, when the row does not show it as text. */
    variantLabel?: string;
    /** Not for a list with size small. Makes the whole row a button that emits `click`. It then has no other buttons: use `actions` on a row that is not selectable. */
    selectable?: boolean;
    /** Makes the whole row a link. */
    href?: string;
    /** What a selectable row does: open a view (right), a menu (down) or a page outside the app in a new tab (external). */
    arrow?: 'right' | 'down' | 'external';
}>(), {
    value: undefined,
    placeholder: undefined,
    description: undefined,
    icon: undefined,
    layout: undefined,
    variant: undefined,
    variantLabel: undefined,
    href: undefined,
    arrow: 'right',
});

const emit = defineEmits<{
    /** A selectable row or a row with a link is clicked. */
    click: [event: MouseEvent];
}>();

defineSlots<{
    /** The value, instead of the `value` prop. */
    default?(): any;
    /** Belongs to the value and follows it, such as an STIcon or a tiny STButton with more information. */
    suffix?(): any;
    /** Small buttons at the end of a row that is not selectable, such as edit or delete. */
    actions?(): any;
    /** An amount at the end of the row, before the arrow, such as an STPrice for each of several payments. */
    right?(): any;
    /** More lines below the value and description, such as several STSecondaryText. */
    footer?(): any;
}>();

const slots = useSlots();
const list = useDefinitionList();
const labelId = useId();
const valueId = useId();

const values = computed(() => (Array.isArray(props.value) ? props.value : [props.value])
    .map(value => typeof value === 'object' && value !== null ? value : { value: value ?? '', description: undefined })
    .filter(value => value.value));
const textValue = computed(() => values.value.map(value => value.value).join('\n'));
// Not a computed: slots are not reactive
function hasValue() {
    return !!slots.default || values.value.length > 0;
}
const interactive = computed(() => props.selectable || !!props.href);
const arrowIcon = computed(() => props.arrow === 'external' ? 'external' : `arrow-${props.arrow}-small`);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-definition-list-item {
    position: relative;
    // Keeps the hover background behind the text of this row only
    isolation: isolate;
}

dt {
    display: flex;
    gap: 8px;
    // Bolder than the value, so it can be lighter and still easy to read
    color: $color-dark-light;
    font-size: 13px;
    font-weight: $font-weight-semibold;
    line-height: 1.5;
    text-wrap: pretty;
}

.st-definition-list-item-label {
    // Lines up with the first line of the value, instead of the icon
    align-self: baseline;
}

// More specific than the display of STIcon
.st-definition-list-item dt > .st-definition-list-item-label-icon {
    // Too busy in a narrow list
    display: none;
    // Centered on the first line of the label
    margin-top: 1px;
}

dd {
    display: flex;
    gap: 12px;
    min-width: 0;
    margin: 0;
    color: $color-dark;
    font-size: 15px;
    font-weight: $font-weight-default;
    line-height: 1.45;
    -webkit-touch-callout: default;
    -webkit-user-select: text;
    user-select: text;
}

.st-definition-list-item-content {
    flex: 1;
    min-width: 0;
}

.st-definition-list-item-value {
    display: inline;

    &.st-definition-list-item-several {
        display: block;

        + .st-definition-list-item-several {
            margin-top: 4px;
        }
    }
}

.st-definition-list-item-text,
.st-definition-list-item-description {
    white-space: pre-line;
}

.st-definition-list-item-placeholder,
.st-definition-list-item-description {
    color: $color-dark-lighter;
}

.st-definition-list-item-description {
    font-size: 13px;
    line-height: 1.5;
}

.st-definition-list-item-truncated {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.st-definition-list-item-variant-icon {
    align-self: center;
}

.st-definition-list-item-suffix {
    display: inline-flex;
    gap: 4px;
    margin-left: 6px;
    vertical-align: middle;
}

.st-definition-list-item-actions {
    display: flex;
    flex: none;
    gap: 4px;
    align-self: center;
    // The buttons do not make the row higher
    margin: -6px 0;
}

.st-definition-list-item-right {
    flex: none;
    align-self: center;
}

// The buttons stay clickable in a selectable row, and the rest opens the row
.st-definition-list-item[data-selectable] :is(.st-definition-list-item-suffix, .st-definition-list-item-actions) {
    position: relative;
    z-index: 1;
    pointer-events: none;

    :slotted(:is(a, button, input, select)) {
        pointer-events: auto;
    }
}

// Keeps a small button next to a value that is as wide as the row, instead of on a line of its own
.st-definition-list-item-action:has(+ .st-definition-list-item-suffix) {
    max-width: calc(100% - 28px);
}

.st-definition-list-item-arrow {
    align-self: center;
    // Does not make the row higher
    margin: -2px 0;
    color: $color-gray-1;
}

.st-definition-list-item-action {
    appearance: none;
    // Unlike an inline-block, its baseline is that of the first line, which the label lines up with
    display: inline-flex;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-align: inherit;
    text-decoration: none;
    overflow-wrap: inherit;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    // The whole row is the click area, with a background behind its text
    &::before,
    &::after {
        content: '';
        position: absolute;
        inset: 0 -10px;
        border-radius: $border-radius;
    }

    &::before {
        z-index: -1;
        background: var(--color-current-background-shade, #{$color-background-shade});
        opacity: 0;
        transition: opacity 0.1s;
    }

    @media (hover: hover) {
        &:hover::before {
            opacity: 1;
        }
    }

    &:active::before {
        background: var(--color-current-background-shade-darker, #{$color-background-shade-darker});
        opacity: 1;
        transition: none;
    }

    &:focus-visible {
        outline: none;

        &::after {
            @include focus-outline;
            outline-offset: -2px;
        }
    }
}

.st-definition-list-item[data-size='medium'],
.st-definition-list-item[data-size='large'] {
    padding: 10px 0;

    &:not(:first-child) {
        border-top: $border-width-thin solid $color-border-lighter;
    }

    > dd {
        margin-top: 2px;
    }
}

.st-definition-list-item[data-size='large'] {
    > dt {
        @include color-on-background($color-primary);
        font-size: 11px;
        font-weight: $font-weight-semibold;
        text-transform: uppercase;
    }

    > dd {
        font-size: 17px;
        line-height: 1.4;
    }
}

@mixin label-next-to-value($label-width, $gap) {
    display: grid;
    grid-template-columns: $label-width minmax(0, 1fr);
    gap: 0 $gap;
    align-items: baseline;
    padding: 9px 0;

    > dd {
        margin-top: 0;
    }

    // An input, such as a small STDropdown, is higher than the text of the label
    &:has(> dd .input) {
        align-items: center;
    }
}

.st-definition-list-item[data-size='medium'] {
    // Set by useLabelsNextToValues in a list narrower than 400 px, if all the values fit
    &[data-label-beside] {
        @include label-next-to-value(var(--st-definition-list-label-width), 20px);
    }

    &[data-layout='default'] {
        @container st-definition-list (min-width: 400px) {
            // The same width in every list, so the values of lists below each other line up
            @include label-next-to-value(clamp(140px, 33%, 240px), 24px);
        }
    }

    // The value is the title of the list below it. In a wide list, their place next to the label already shows that.
    @container st-definition-list not (min-width: 400px) {
        &:has(> dd dl) > dd > .st-definition-list-item-content > .st-definition-list-item-value {
            font-size: 17px;
        }
    }

    @container st-definition-list (min-width: 400px) {
        .st-definition-list-item-label-icon {
            display: inline-flex;
        }
    }
}

.st-definition-list-item[data-size='small'] {
    // The label and value are cells of the grid of the list
    display: contents;

    // The text style of a description, because it belongs to the row around the list
    > dt,
    > dd,
    .st-definition-list-item-placeholder,
    .st-definition-list-item-description {
        color: $color-gray-text;
    }

    > dt {
        font-weight: $font-weight-default;
    }

    > dd {
        // The click area of a selectable row, and its background behind the text of only this row
        position: relative;
        isolation: isolate;
        font-size: 13px;
        line-height: 1.5;
    }

    > dt:has(+ dd .input),
    > dd:has(.input) {
        align-self: center;
    }
}

// In a row of another list it is not a description: the color of the value above it, so it differs from the labels around it
.st-definition-list-item .st-definition-list-item[data-size='small'] {
    > dt,
    > dd {
        color: $color-dark;
    }
}

// The input keeps its own width
dd:has(.input) .st-definition-list-item-value {
    display: flex;
}
</style>
