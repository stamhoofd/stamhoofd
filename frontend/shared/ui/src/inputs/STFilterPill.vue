<template>
    <span
        class="st-filter-pill"
        :data-size="pillSize"
        :data-width="pillWidth"
        :data-readonly="readonly ? '' : undefined"
        :data-relation="isRelation ? '' : undefined"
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
                :data-conditions="conditions ? (conditions.length === 1 ? 'single' : 'multiple') : undefined"
                @click="select('value', $event)"
            >
                <span v-if="!conditions && $slots['value-prefix']" class="value-prefix">
                    <slot name="value-prefix" />
                </span>
                <span class="text" :title="fullValue">
                    <template v-if="conditions">
                        <span v-for="(token, index) in conditionTokens" :key="index" :class="['token', token.kind, { muted: token.kind === 'connector' || token.kind === 'operator' }]">{{ token.text }}</span>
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
import { computed, inject, useId } from 'vue';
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
// “Heeft” · historische inschrijving · conditions. A filter group “Niet” has a name and conditions, but no operator.
const isRelation = computed(() => !!props.conditions && !!props.operator && !!props.name);
// A relation reads as a sentence with its operator: “Heeft historische inschrijving verwijderen”
const sentenceName = computed(() => isRelation.value ? `${props.operator} ${props.name}` : props.name);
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

// The name and the value grow equally up to their own width. At full width the growing part has an auto maximum, so it
// then stretches over the space that is left. So a short value stays complete and the name gets the rest, and a long
// name and a long value share the space. Only their text truncates.
const columns = computed(() => {
    const columns: string[] = segments.value.map((segment) => {
        if (segment === growingSegment.value) {
            return 'minmax(0, auto)';
        }
        return segment === 'operator' ? 'max-content' : 'minmax(0, max-content)';
    });
    if (showRemove.value) {
        columns.push('var(--pill-height)');
    }
    return columns.join(' ');
});

const fullName = computed(() => props.namePrefix ? `${props.namePrefix} › ${props.name}` : props.name);

// The name of a single condition shortens first, so its value stays readable (“Inschrijvingsgroep is Juniors” becomes
// “Inschr… is Juniors”). A condition without a value, such as a subgroup “(…)”, shortens like a value. Several
// conditions are one text that is cut off at the end, so none of them disappears completely.
const conditionTokens = computed(() => {
    const tokens: { text: string; kind: 'connector' | 'name' | 'operator' | 'value' }[] = [];
    for (const condition of props.conditions ?? []) {
        if (tokens.length && props.connector) {
            tokens.push({ text: ` ${props.connector}`, kind: 'connector' });
        }
        tokens.push({ text: (tokens.length ? ' ' : '') + condition.name, kind: condition.value ? 'name' : 'value' });
        if (condition.operator) {
            tokens.push({ text: ` ${condition.operator}`, kind: 'operator' });
        }
        if (condition.value) {
            tokens.push({ text: ` ${condition.value}`, kind: 'value' });
        }
    }
    // The parts keep their spaces (white-space: pre), so other whitespace becomes one space
    return tokens.map(token => ({ ...token, text: token.text.replace(/\s+/g, ' ') }));
});

const fullValue = computed(() => props.conditions ? conditionTokens.value.map(token => token.text).join('') : props.value);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

// The border, radius, background and shadow of an STDropdown, so the pill and the dropdown next to it look alike
.st-filter-pill {
    --pill-height: 28px;
    --pill-padding: 8px;
    --pill-icon-size: 14px;
    --pill-gap: 6px;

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
    gap: var(--pill-gap);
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
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.muted {
    color: $color-gray-1;
}

// The name of a single condition shortens first, then its value. The gray words keep their width.
.value-segment[data-conditions='single'] > .text {
    display: flex;

    > .token {
        flex: none;
        // Keeps the space at the start of a part
        white-space: pre;
    }

    > .name,
    > .value {
        flex-shrink: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    // Many times faster than the value, so the value only shortens once the name is gone
    > .name {
        flex-shrink: 1000;
    }
}

.pill-icon {
    --st-icon-size: var(--pill-icon-size);
    flex: none;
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

// The conditions are what matters in a relation pill, so at full width its name gives up width first: four times as fast
// as the conditions, down to 3em of text. In a narrow pill the name keeps at most 30% of the pill, so the conditions and
// the × keep room. A grid cannot shrink its columns at different rates, so this pill is a flex row.
.st-filter-pill[data-width='full'][data-relation] {
    display: flex;

    > .segment {
        flex: none;
    }

    > .name-segment {
        flex: 0 4 auto;
        // The border, the padding, the icon, the gap after it and 3em of text. A name shorter than 3em gets some space after it.
        min-width: min(calc(1px + 2 * var(--pill-padding) + var(--pill-icon-size) + var(--pill-gap) + 3em), 30%);
    }

    > .value-segment {
        flex: 1 1 auto;
    }

    > .remove-segment {
        width: var(--pill-height);
    }
}
</style>
