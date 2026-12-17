<template>
    <div
        class="st-condition-list"
        :data-variant="variant"
        :data-layout="layout"
        :data-size="pillLayout.size"
        role="group"
        :aria-label="label ?? defaultLabel"
    >
        <span v-for="row in rows()" :key="row.key" class="condition">
            <span v-if="row.connector === 'select'" class="mode">
                <select v-model="mode" :aria-label="modeLabel">
                    <option value="and">{{ andLabel }}</option>
                    <option value="or">{{ orLabel }}</option>
                </select>
                <STIcon class="mode-arrow" name="arrow-down-small" size="small" />
            </span>
            <span v-else-if="row.connector === 'word'" class="connector">{{ modeWord }}</span>

            <component :is="row.condition" v-if="row.condition" />
            <STButton v-else variant="outline" icon="plus" @click="emit('add', $event)">
                {{ addLabel ?? defaultAddLabel }}
            </STButton>
        </span>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import type { VNode } from 'vue';
import { Comment, computed, Fragment, provide, Text } from 'vue';
import STButton from '../actions/STButton.vue';
import STIcon from '../typography/STIcon.vue';
import type { ConditionMode } from './ConditionList.ts';
import type { FilterPillLayout } from './FilterPill.ts';
import { filterPillLayoutKey } from './FilterPill.ts';

const props = withDefaults(defineProps<{
    /**
     * Popover: in the popover of a relation or filter group, one condition per row. The popover draws the surface.
     * Embedded: in a page, the conditions side by side, on a phone full width below each other.
     * List: the active filters on a phone, full width below each other, without “en/of”. The view around it shows the title and “Wissen”.
     */
    variant?: 'popover' | 'embedded' | 'list';
    /** Text of the add button, such as “Voorwaarde”. Defaults to “Filter”. */
    addLabel?: string;
    /** Accessible name of the list, such as the title of the view around it. Defaults to “Voorwaarden van de filter”. */
    label?: string;
}>(), {
    variant: 'popover',
    addLabel: undefined,
    label: undefined,
});

/** Whether all conditions have to match (“en”) or one of them (“of”). The list variant always uses “en”. */
const mode = defineModel<ConditionMode>('mode', { default: 'and' });

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
}>();

const slots = defineSlots<{
    /** One STFilterPill per condition. A subgroup is a filter group pill. */
    default?(): VNode[];
}>();

const $t = useTranslate();
const defaultLabel = $t('Voorwaarden van de filter');
const defaultAddLabel = $t('%2J');
const modeLabel = $t('Combineer de voorwaarden met');
const andLabel = $t('%M1');
const orLabel = $t('%GT');

// The size of the window when the list is created, the same check other phone layouts use
const isMobile = useIsMobile();

/** Inline: side by side and wrapping. Stacked: one condition per row, the words in a column of a fixed width. */
const layout = computed(() => props.variant === 'embedded' && !isMobile ? 'inline' : 'stacked');
const modeWord = computed(() => mode.value === 'or' ? orLabel : andLabel);

const pillLayout = computed<FilterPillLayout>(() => {
    if (props.variant === 'list' || (props.variant === 'embedded' && isMobile)) {
        return { size: 'large', width: 'full' };
    }
    return { size: 'medium', width: 'auto' };
});
provide(filterPillLayoutKey, pillLayout);

function flatten(nodes: VNode[]): VNode[] {
    return nodes.flatMap((node) => {
        if (node.type === Fragment && Array.isArray(node.children)) {
            return flatten(node.children as VNode[]);
        }
        if (node.type === Comment || (node.type === Text && typeof node.children === 'string' && !node.children.trim())) {
            return [];
        }
        return [node];
    });
}

type Row = {
    key: PropertyKey;
    /** Undefined for the row with the add button. */
    condition?: VNode;
    connector: 'select' | 'word' | null;
};

// Called from the template, so the slot renders as part of this component's render.
function rows(): Row[] {
    const conditions = flatten(slots.default?.() ?? []);

    const rows: Row[] = conditions.map((condition, index) => ({
        key: condition.key ?? index,
        condition,
        connector: props.variant === 'list' || index === 0 ? null : (index === 1 ? 'select' : 'word'),
    }));

    // The popover repeats the word before the add button once the conditions show it
    rows.push({ key: Symbol.for('add'), connector: props.variant === 'popover' && conditions.length > 1 ? 'word' : null });
    return rows;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

// The sizes of the list itself. Pills and buttons bring their own sizes.
.st-condition-list {
    --st-condition-list-row-height: 28px;
    --st-condition-list-gap: 8px;
    --st-condition-list-inline-gap: 6px;
    --st-condition-list-word-width: 60px;
    --st-condition-list-word-font-size: 14px;

    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--st-condition-list-gap);
    min-width: 0;

    &[data-size='large'] {
        --st-condition-list-row-height: 40px;
        --st-condition-list-word-width: 64px;
        --st-condition-list-word-font-size: 15px;
    }

    &[data-layout='inline'] {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--st-condition-list-gap) var(--st-condition-list-inline-gap);
    }
}

// Selectors start at the list itself, so a list inside another one keeps its own layout
$stacked: '.st-condition-list[data-layout="stacked"] > .condition';

// A word stays on the same line as the pill after it
.condition {
    display: flex;
    align-items: center;
    gap: var(--st-condition-list-inline-gap);
    min-width: 0;

    // The add button keeps its own width in a full-width list
    > :deep(.st-filter-pill[data-width='full']) {
        flex: 1 1 auto;
    }
}

#{$stacked} {
    gap: 0;

    > .connector,
    > .mode {
        width: var(--st-condition-list-word-width);
    }
}

.connector {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    height: var(--st-condition-list-row-height);
    color: $color-gray-1;
    font-size: var(--st-condition-list-word-font-size);
    font-weight: $font-weight-medium;
}

// Replaced by STDropdown once it has a small size
.mode {
    position: relative;
    display: flex;
    flex: none;
    box-sizing: border-box;
    height: var(--st-condition-list-row-height);

    #{$stacked} > & {
        padding-right: 8px;
    }

    select {
        box-sizing: border-box;
        width: 100%;
        height: 100%;
        margin: 0;
        padding: 0 20px 0 8px;
        border: 1px solid $color-border;
        border-radius: 6px;
        background: $color-background;
        color: $color-dark;
        font: inherit;
        font-size: 14px;
        font-weight: $font-weight-medium;
        appearance: none;
        cursor: pointer;

        .st-condition-list[data-size='large'] & {
            font-size: 16px;
        }
    }
}

.mode-arrow {
    position: absolute;
    top: 50%;
    right: 4px;
    color: $color-gray-1;
    pointer-events: none;
    transform: translateY(-50%);

    #{$stacked} & {
        right: 12px;
    }
}
</style>
