<template>
    <span
        ref="pill"
        class="st-filter-pill"
        :data-size="pillSize"
        :data-width="pillWidth"
        :data-readonly="readonly ? '' : undefined"
        :style="{ gridTemplateColumns: columns }"
    >
        <template v-for="segment of segments" :key="segment">
            <component
                :is="segmentTag('name')"
                v-if="segment === 'name'"
                v-bind="segmentAttributes('name')"
                class="segment name-segment"
                @click="select('name', $event)"
            >
                <STIcon v-if="icon" class="pill-icon" :name="icon" />
                <span :id="nameId" class="text" :title="fullName">
                    <span v-if="namePrefix" class="muted">{{ namePrefix }} › </span>{{ name }}
                </span>
            </component>

            <component
                :is="segmentTag('operator')"
                v-else-if="segment === 'operator'"
                v-bind="segmentAttributes('operator')"
                class="segment operator-segment"
                @click="select('operator', $event)"
            >
                <span class="text">{{ operator }}</span>
            </component>

            <component
                :is="segmentTag('value')"
                v-else
                v-bind="segmentAttributes('value')"
                class="segment value-segment"
                :data-conditions="conditions ? '' : undefined"
                @click="select('value', $event)"
            >
                <span v-if="!conditions && $slots['value-prefix']" class="value-prefix">
                    <slot name="value-prefix" />
                </span>
                <span class="text" :title="fullValue">
                    <template v-if="conditions">
                        <span v-for="(token, index) in conditionTokens" :key="index" :class="{ muted: token.muted }">{{ token.text }}</span>
                    </template>
                    <template v-else>{{ value }}</template>
                </span>
            </component>
        </template>

        <button
            v-if="showRemove"
            type="button"
            class="segment remove-segment"
            :aria-label="removeLabel"
            @click="emit('remove', $event)"
        >
            <STIcon class="pill-icon" name="close" />
        </button>
    </span>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, inject, onBeforeUnmount, onMounted, useId, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '../hooks/useResizeObserver.ts';
import STIcon from '../typography/STIcon.vue';
import type { FilterPillCondition, FilterPillSegment } from './FilterPill.ts';
import { filterPillLayoutKey } from './FilterPill.ts';

const props = withDefaults(defineProps<{
    /** Gray icon of the filter, before the name. */
    icon?: string;
    /** Name of the filter. Omit for a filter group, which shows only its conditions. */
    name?: string;
    /** Gray text before the name, such as the questionnaire of a question: “Medische fiche › Allergieën”. */
    namePrefix?: string;
    /** Short operator, such as “is” or “≥”. Together with `conditions` it is shown first: the operator of a relation (“Heeft”, “Heeft geen”) or the en/of of a filter group. */
    operator?: string;
    /** Value text. With more than two values, pass a count such as “4 groepen”. */
    value?: string;
    /** Conditions of a relation or group pill, shown as one text instead of the value. */
    conditions?: FilterPillCondition[];
    /** Gray word between the conditions, such as “en” or “of”. */
    connector?: string;
    /** The part whose popover is open. It stays light gray while open. */
    open?: FilterPillSegment | null;
    /** Small (24 px, read-only lists), medium (28 px, the default, below a search bar) or large (40 px, on a phone). Defaults to the size an STConditionList around it chooses. */
    size?: 'small' | 'medium' | 'large';
    /** Auto (as wide as the content) or full (the width of the parent, the value fills the space, or the name when there is no value; × keeps its width). Defaults to the width an STConditionList around it chooses. */
    width?: 'auto' | 'full';
    /** Shows the pill as text only: no click zones and no remove button. */
    readonly?: boolean;
    /** The parts with their own action, such as the operator of a filter with more than one operator. Only these get a click zone; the others are text. Defaults to all parts. */
    interactive?: FilterPillSegment[];
}>(), {
    icon: undefined,
    name: undefined,
    namePrefix: undefined,
    operator: undefined,
    value: undefined,
    conditions: undefined,
    connector: undefined,
    open: null,
    size: undefined,
    width: undefined,
    readonly: false,
    interactive: undefined,
});

const emit = defineEmits<{
    /** A part of the pill was clicked. Open its popover below the clicked element (`event.currentTarget`). */
    click: [segment: FilterPillSegment, event: MouseEvent];
    /** The remove button was clicked. */
    remove: [event: MouseEvent];
}>();

defineSlots<{
    /** Icons or thumbnails of the values, before the value text. Icons inherit the size of the pill and sit 2 px apart. */
    'value-prefix'?(): any;
}>();

const $t = useTranslate();
// A relation reads as a sentence with its operator: “Heeft historische inschrijving verwijderen”
const sentenceName = computed(() => props.conditions && props.operator && props.name ? `${props.operator} ${props.name}` : props.name);
const removeLabel = computed(() => sentenceName.value ? $t('{filter} verwijderen', { filter: sentenceName.value }) : $t('Filter verwijderen'));

const layout = inject(filterPillLayoutKey, null);
const pillSize = computed(() => props.size ?? layout?.value.size ?? 'medium');
const pillWidth = computed(() => props.width ?? layout?.value.width ?? 'auto');

const nameId = useId();

function isInteractive(segment: FilterPillSegment) {
    return !props.readonly && (!props.interactive || props.interactive.includes(segment));
}

function segmentTag(segment: FilterPillSegment) {
    return isInteractive(segment) ? 'button' : 'span';
}

function segmentAttributes(segment: FilterPillSegment) {
    if (!isInteractive(segment)) {
        return {};
    }
    return {
        'type': 'button',
        'aria-expanded': props.open === segment,
        // The operator and value buttons are named by their own text (“is”, “Welpen”); the name of the filter describes them
        'aria-describedby': segment !== 'name' && segments.value.includes('name') ? nameId : undefined,
    };
}

function select(segment: FilterPillSegment, event: MouseEvent) {
    if (!isInteractive(segment)) {
        return;
    }
    emit('click', segment, event);
}

const showRemove = computed(() => !props.readonly);

// A relation reads as a sentence: “Heeft” · historische inschrijving · werkjaar is 2025-2026
const segments = computed<FilterPillSegment[]>(() => {
    const order: FilterPillSegment[] = props.conditions ? ['operator', 'name', 'value'] : ['name', 'operator', 'value'];
    return order.filter((segment) => {
        switch (segment) {
            case 'name': return !!props.name;
            case 'operator': return !!props.operator;
            case 'value': return !!props.value || !!props.conditions;
        }
    });
});

// At full width the value takes the space that is left, or the name when there is no value. The × keeps its width.
const growingSegment = computed<FilterPillSegment | null>(() => {
    if (pillWidth.value !== 'full') {
        return null;
    }
    if (segments.value.includes('value')) {
        return 'value';
    }
    if (segments.value.includes('name')) {
        return 'name';
    }
    return segments.value.at(-1) ?? null;
});

// A growing value is a flexible track: the name first gets its natural width, the value the rest. The value keeps at
// least 6em, or its own width when that is less (measured in fitValue), so a short value stays complete and a long one
// partly visible when the name alone is too long.
const columns = computed(() => {
    const columns: string[] = segments.value.map((segment) => {
        if (segment === growingSegment.value) {
            return segment === 'value' ? 'minmax(min(6em, var(--pill-value-width, 6em), 100%), 1fr)' : 'minmax(0, auto)';
        }
        return segment === 'operator' ? 'max-content' : 'minmax(0, max-content)';
    });
    if (showRemove.value) {
        columns.push('var(--pill-height)');
    }
    return columns.join(' ');
});

const fullName = computed(() => props.namePrefix ? `${props.namePrefix} › ${props.name}` : props.name);

const conditionTokens = computed(() => {
    const tokens: { text: string; muted: boolean }[] = [];
    for (const condition of props.conditions ?? []) {
        if (tokens.length && props.connector) {
            tokens.push({ text: ` ${props.connector}`, muted: true });
        }
        tokens.push({ text: (tokens.length ? ' ' : '') + condition.name, muted: false });
        if (condition.operator) {
            tokens.push({ text: ` ${condition.operator}`, muted: true });
        }
        if (condition.value) {
            tokens.push({ text: ` ${condition.value}`, muted: false });
        }
    }
    return tokens;
});

const fullValue = computed(() => props.conditions ? conditionTokens.value.map(token => token.text).join('') : props.value);

// A full-width pill on a phone can be too narrow for its value. Then the images of the values make way first, the icon
// of the filter next, and then the name gives up width, down to 4em. A relation reads as a sentence without its name
// (“Heeft · Wachtlijst is Givers”), so last its name makes way completely. Every check starts from the full pill, so a
// wider pill shows them again.
const compactSteps = ['value-prefix', 'icons'] as const;
const pillElement = useTemplateRef<HTMLElement>('pill');

// The widths without transforms, such as a popup that scales while another one opens on top of it: scrollWidth ignores them.
// The texts are found by class: a ref inside the v-for of the segments would be a list.
function fitValue() {
    const pill = pillElement.value;
    if (!pill) {
        return;
    }
    const name = pill.querySelector<HTMLElement>('.name-segment > .text');
    const valueSegment = pill.querySelector<HTMLElement>('.value-segment');
    const value = valueSegment?.querySelector<HTMLElement>(':scope > .text');
    delete pill.dataset.compact;
    name?.style.removeProperty('max-width');
    pill.style.removeProperty('--pill-value-width');
    if (pillWidth.value !== 'full' || !valueSegment || !value || !pill.offsetWidth) {
        return;
    }
    const scale = pill.getBoundingClientRect().width / pill.offsetWidth;
    const width = (element: HTMLElement) => element.getBoundingClientRect().width / scale;
    // How many pixels of the value are cut off. scrollWidth is rounded, so a text with a fractional width is no wider than its box.
    const cutOffWidth = () => value.scrollWidth - Math.ceil(width(value));

    // A short value keeps only its own width, not 6em, so a long name gets the rest. Measured again once its images hide.
    const fitValueColumn = () => pill.style.setProperty('--pill-value-width', `${naturalWidth(valueSegment, value, width)}px`);
    fitValueColumn();

    for (const step of compactSteps) {
        if (cutOffWidth() <= 0) {
            return;
        }
        pill.dataset.compact = step;
        fitValueColumn();
    }
    const missing = cutOffWidth();
    if (missing > 0 && name) {
        const minWidth = 4 * parseFloat(getComputedStyle(pill).fontSize);
        const nameWidth = width(name);
        if (nameWidth > minWidth) {
            // 1 px extra for the rounding of the widths
            name.style.maxWidth = `${Math.max(minWidth, nameWidth - missing - 1)}px`;
        }
    }
    if (props.conditions && name && cutOffWidth() > 0) {
        name.style.removeProperty('max-width');
        pill.dataset.compact = 'name';
    }
}

/**
 * The width of the value segment with its whole text: its border, padding, the visible images before the text and the text.
 * 1 px extra, because scrollWidth rounds the width of the text down.
 */
function naturalWidth(segment: HTMLElement, text: HTMLElement, width: (element: HTMLElement) => number) {
    const style = getComputedStyle(segment);
    const prefix = segment.querySelector<HTMLElement>(':scope > .value-prefix');
    // A hidden prefix has no width
    const prefixWidth = prefix?.offsetWidth ? width(prefix) + parseFloat(style.columnGap) : 0;
    const edges = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    return Math.ceil(edges + prefixWidth + text.scrollWidth + 1);
}

useResizeObserver(pillElement, () => fitValue());
onMounted(() => {
    fitValue();
    // A web font that loads later changes the width of the texts, but not the size of the pill
    document.fonts.addEventListener('loadingdone', fitValue);
});
onBeforeUnmount(() => document.fonts.removeEventListener('loadingdone', fitValue));
watch(() => [props.icon, props.name, props.namePrefix, props.operator, props.value, conditionTokens.value, pillSize.value, pillWidth.value], fitValue, { flush: 'post' });
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

// The border, radius, background and shadow of an STDropdown, so the pill and the dropdown next to it look alike
.st-filter-pill {
    --pill-height: 28px;
    --pill-padding: 8px;
    --pill-icon-size: 14px;

    display: inline-grid;
    box-sizing: border-box;
    max-width: 100%;
    height: var(--pill-height);
    border: $border-width solid $color-border-shade;
    border-radius: $border-radius;
    overflow: hidden;
    background: $color-background;
    background: var(--color-input-background, #{$color-background});
    @extend %style-input-shadow;
    color: $color-dark;
    font-size: 14px;
    font-weight: 500;
    line-height: 18px;
    vertical-align: middle;

    &[data-size='small'] {
        --pill-height: 24px;
        --pill-padding: 7px;
        font-size: 13px;
        line-height: 16px;
    }

    &[data-size='large'] {
        --pill-height: 40px;
        --pill-padding: 12px;
        --pill-icon-size: 16px;
        font-size: 15px;
        line-height: 20px;
    }

    &[data-width='full'] {
        display: grid;
        width: 100%;
    }
}

.segment {
    display: flex;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    min-width: 0;
    margin: 0;
    padding: 0 var(--pill-padding);
    border: 0;
    border-radius: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;

    & + .segment {
        border-left: 1px solid $color-border;
    }
}

button.segment {
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    // Touch screens keep hover on the last tapped element, which would look like an open part
    @media (hover: hover) {
        &:hover {
            background: $color-background-shade;
        }
    }

    &[aria-expanded='true'] {
        background: $color-background-shade;
    }

    &:active {
        background: $color-background-shade-darker;
    }

    &:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px $color-primary;
    }
}

.name-segment > .text {
    max-width: 240px;
}

.value-segment > .text {
    max-width: 320px;
}

.value-segment[data-conditions] > .text {
    max-width: 480px;
}

.operator-segment {
    color: $color-gray-4;
}

.text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.muted {
    color: $color-gray-1;
}

.pill-icon {
    --st-icon-size: var(--pill-icon-size);
    color: $color-gray-1;
}

.value-prefix {
    --st-icon-size: var(--pill-icon-size);
    display: inline-flex;
    color: $color-gray-1;
    flex: none;
    align-items: center;
    gap: 2px;
}

.remove-segment {
    justify-content: center;
    padding: 0;
}

.st-filter-pill[data-width='full'] .segment > .text {
    max-width: none;
}

.st-filter-pill[data-compact] .value-prefix,
.st-filter-pill:is([data-compact='icons'], [data-compact='name']) .name-segment > .pill-icon {
    display: none;
}

// The name of a relation keeps its place in the grid, without width, so the conditions stay in their column. It stays
// in the accessible description of the conditions and in the label of the remove button.
.st-filter-pill[data-compact='name'] .name-segment {
    visibility: hidden;
    padding: 0;
    border: 0;

    > .text {
        max-width: 0;
    }
}
</style>
