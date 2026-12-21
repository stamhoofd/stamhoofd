<template>
    <div
        class="st-condition-list"
        :data-variant="variant"
        :data-layout="layout"
        :data-size="pillLayout.size"
        role="group"
        :aria-label="label ?? defaultLabel"
    >
        <div v-for="row in rows()" :key="row.key" class="condition">
            <div v-if="row.connector === 'select'" class="mode">
                <STDropdown v-model="mode" :size="controlSize" :width="layout === 'stacked' ? 'full' : 'default'" :label="modeLabel">
                    <option value="and">
                        {{ andLabel }}
                    </option>
                    <option value="or">
                        {{ orLabel }}
                    </option>
                </STDropdown>
            </div>
            <span v-else-if="row.connector === 'word'" class="connector">{{ modeWord }}</span>

            <STSecondaryText v-if="row.hint" :label="row.hint" />
            <component :is="row.condition" v-else-if="row.condition" />
            <STButton v-else ref="add" variant="outline" :size="controlSize" icon="plus" @click="emit('add', $event)">
                {{ addLabel ?? defaultAddLabel }}
            </STButton>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import type { VNode } from 'vue';
import { Comment, computed, Fragment, provide, Text, useTemplateRef } from 'vue';
import STButton from '../actions/STButton.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import type { ConditionMode } from './ConditionList.ts';
import STDropdown from './STDropdown.vue';
import type { FilterPillLayout } from './FilterPill.ts';
import { filterPillLayoutKey } from './FilterPill.ts';

const props = withDefaults(defineProps<{
    /**
     * Popover: in the popover of a relation or filter group, one condition per row. The popover draws the border and shadow, the list the space inside it.
     * Embedded: in a page, the conditions side by side, on a phone full width below each other.
     * List: the active filters on a phone, full width below each other. It shows no “en/of”, so only use it for conditions that all have to match.
     * The view around it shows the title and “Wissen”.
     */
    variant?: 'popover' | 'embedded' | 'list';
    /** Text of the add button, such as “Voorwaarde”. Defaults to “Filter”. */
    addLabel?: string;
    /** Accessible name of the list, such as the title of the view around it. Defaults to “Voorwaarden van de filter”. */
    label?: string;
    /** Shown before the add button while the list has no conditions, such as how its conditions will combine. */
    emptyHint?: string;
}>(), {
    variant: 'popover',
    addLabel: undefined,
    label: undefined,
    emptyHint: undefined,
});

/** Whether all conditions have to match (“en”) or one of them (“of”). The list variant does not show it: only use that variant with “en”. */
const mode = defineModel<ConditionMode>('mode', { default: 'and' });

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
}>();

const slots = defineSlots<{
    /** One STFilterPill per condition. A subgroup is a filter group pill. */
    default?(): VNode[];
}>();

// The add button is rendered in the loop over the rows, so the ref is a list with that one button
const addButton = useTemplateRef<InstanceType<typeof STButton>[]>('add');

defineExpose({
    /** Focuses the add button, e.g. in a view that shows the list without a field to type in. */
    focusAdd: (options?: FocusOptions) => (addButton.value?.[0]?.$el as HTMLElement | undefined)?.focus(options),
});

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

// The dropdown and the add button have the height of the pills: 28 px next to medium pills, 40 px next to large pills.
// They follow the size the list gives its pills, not a size prop set on a single pill.
const controlSize = computed(() => pillLayout.value.size === 'large' ? 'large' : 'small');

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
    /** Undefined for the row with the add button and for the hint. */
    condition?: VNode;
    hint?: string;
    connector: 'select' | 'word' | null;
};

// Called from the template, so the slot renders as part of this component's render.
function rows(): Row[] {
    const conditions = flatten(slots.default?.() ?? []);

    const rows: Row[] = conditions.map((condition, index) => ({
        key: condition.key ?? `index-${index}`,
        condition,
        connector: props.variant === 'list' || index === 0 ? null : (index === 1 ? 'select' : 'word'),
    }));

    if (!conditions.length && props.emptyHint) {
        rows.push({ key: Symbol.for('hint'), hint: props.emptyHint, connector: null });
    }

    // The popover repeats the word before the add button once the conditions show it
    rows.push({ key: Symbol.for('add'), connector: props.variant === 'popover' && conditions.length > 1 ? 'word' : null });
    return rows;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

// The sizes of the list itself. Pills and buttons bring their own sizes.
.st-condition-list {
    --st-condition-list-gap: 8px;
    --st-condition-list-inline-gap: 6px;
    --st-condition-list-word-font-size: 14px;

    min-width: 0;

    &[data-variant='popover'] {
        padding: 12px;
    }

    &[data-size='large'] {
        --st-condition-list-word-font-size: 15px;
    }

    // Side by side: a word stays on the same line as the pill after it
    &[data-layout='inline'] {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--st-condition-list-gap) var(--st-condition-list-inline-gap);

        > .condition {
            display: flex;
            align-items: center;
            gap: var(--st-condition-list-inline-gap);
            min-width: 0;
        }
    }

    // Below each other: the words share a column as wide as the widest word or dropdown, so the pills after them line up
    &[data-layout='stacked'] {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        align-items: center;
        justify-items: start;
        gap: var(--st-condition-list-gap) var(--st-condition-list-inline-gap);

        > .condition {
            display: contents;

            // A row without a word starts at the left edge
            > :only-child {
                grid-column: 1 / -1;
            }

            > .connector {
                justify-self: center;
            }

            > .mode {
                justify-self: stretch;
            }

            > :deep(.st-filter-pill) {
                max-width: 100%;
            }

            > :deep(.st-filter-pill[data-width='full']) {
                justify-self: stretch;
            }
        }
    }
}

.connector,
.mode {
    display: flex;
    align-items: center;
}

.connector {
    color: $color-gray-1;
    font-size: var(--st-condition-list-word-font-size);
    font-weight: $font-weight-medium;
}
</style>
