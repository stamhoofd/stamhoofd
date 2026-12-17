<template>
    <div
        class="st-condition-list"
        :data-variant="variant"
        :data-layout="layout"
        :data-size="pillLayout.size"
        role="group"
        :aria-label="variant === 'list' ? undefined : groupLabel"
        :aria-labelledby="variant === 'list' ? titleId : undefined"
    >
        <!-- Renders the slot once per render: the header needs to know whether there are conditions -->
        <template v-for="(list, index) in [rows()]" :key="index">
            <div v-if="variant === 'list'" class="header">
                <h2 :id="titleId" class="title">
                    {{ title ?? defaultTitle }}
                </h2>
                <button v-if="list.length > 1" type="button" class="clear-button" @click="emit('clear', $event)">
                    {{ clearLabel }}
                </button>
            </div>

            <div class="conditions">
                <span v-for="row in list" :key="row.key" class="condition">
                    <span v-if="row.connector === 'select'" class="mode">
                        <select v-model="mode" :aria-label="modeLabel">
                            <option value="and">{{ andLabel }}</option>
                            <option value="or">{{ orLabel }}</option>
                        </select>
                        <STIcon class="mode-arrow" name="arrow-down-small" size="small" />
                    </span>
                    <span v-else-if="row.connector === 'word'" class="connector">{{ modeWord }}</span>

                    <component :is="row.condition" v-if="row.condition" />
                    <button v-else type="button" class="add-button" @click="emit('add', $event)">
                        <STIcon name="plus" size="small" />
                        <span>{{ addLabel ?? defaultAddLabel }}</span>
                    </button>
                </span>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import type { VNode } from 'vue';
import { Comment, computed, Fragment, provide, Text, useId } from 'vue';
import STIcon from '../typography/STIcon.vue';
import type { ConditionMode } from './ConditionList.ts';
import type { FilterPillLayout } from './FilterPill.ts';
import { filterPillLayoutKey } from './FilterPill.ts';

const props = withDefaults(defineProps<{
    /**
     * Popover: in the popover of a relation or filter group, rounded with a shadow, one condition per row.
     * Embedded: in a page without a border, the conditions side by side, on a phone full width below each other.
     * List: the active filters on a phone, full width below each other, without “en/of”, with a title and “Wissen”.
     */
    variant?: 'popover' | 'embedded' | 'list';
    /** Text of the add button, such as “Voorwaarde”. Defaults to “Filter”. */
    addLabel?: string;
    /** Title of the list variant, which also labels the list. Defaults to “Filters”. Not shown in the other variants. */
    title?: string;
}>(), {
    variant: 'popover',
    addLabel: undefined,
    title: undefined,
});

/** Whether all conditions have to match (“en”) or one of them (“of”). The list variant always uses “en”. */
const mode = defineModel<ConditionMode>('mode', { default: 'and' });

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
    /** “Wissen” was clicked in the list variant: remove every condition. Hidden when there are none. */
    clear: [event: MouseEvent];
}>();

const slots = defineSlots<{
    /** One STFilterPill per condition. A subgroup is a filter group pill. */
    default?(): VNode[];
}>();

const $t = useTranslate();
const groupLabel = $t('Voorwaarden van de filter');
const defaultTitle = $t('Filters');
const defaultAddLabel = $t('%2J');
const clearLabel = $t('%fE');
const modeLabel = $t('Combineer de voorwaarden met');
const andLabel = $t('%M1');
const orLabel = $t('%GT');
const titleId = useId();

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

.st-condition-list {
    --pill-height: 28px;
    --connector-width: 60px;

    min-width: 0;

    &[data-variant='popover'] {
        box-sizing: border-box;
        width: fit-content;
        max-width: 100%;
        padding: 12px;
        border-radius: 12px;
        background: $color-background;
        box-shadow:
            0px 10px 60px 0px $color-overlay-shadow,
            0px 15px 30px 0px $color-overlay-shadow;
    }

    &[data-size='large'] {
        --pill-height: 40px;
        --connector-width: 64px;
    }
}

// Selectors start at the list itself, so a list inside another one keeps its own layout
$inline: '.st-condition-list[data-layout="inline"] > .conditions';
$stacked: '.st-condition-list[data-layout="stacked"] > .conditions';
$large: '.st-condition-list[data-size="large"] > .conditions > .condition';

.header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

.title {
    min-width: 0;
    margin: 0;
    color: $color-dark;
    font-size: 20px;
    font-weight: $font-weight-semibold;
    line-height: 1.3;
}

.conditions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
}

#{$inline} {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 6px;
}

// A word stays on the same line as the pill after it
.condition {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;

    // The add button keeps its own width in a full-width list
    > :deep(.st-filter-pill[data-width='full']) {
        flex: 1 1 auto;
    }
}

.connector,
.mode {
    display: flex;
    flex: none;
    align-items: center;
    box-sizing: border-box;
    height: var(--pill-height);
}

#{$stacked} > .condition {
    gap: 0;

    > .connector,
    > .mode {
        width: var(--connector-width);
    }

    > .mode {
        padding-right: 8px;
    }

    .mode-arrow {
        right: 12px;
    }
}

#{$inline} > .condition > .connector {
    padding: 0 2px;
}

// Phones zoom in on form fields below 16 px
#{$large} {
    > .connector,
    > .add-button {
        font-size: 15px;
    }

    > .mode select {
        font-size: 16px;
    }
}

.connector {
    justify-content: center;
    color: $color-gray-1;
    font-size: 14px;
    font-weight: 500;
    line-height: 18px;
}

.mode {
    position: relative;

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
        font-weight: 500;
        line-height: 18px;
        appearance: none;
        cursor: pointer;
        touch-action: manipulation;

        @media (hover: hover) {
            &:hover {
                background: $color-background-shade;
            }
        }

        &:focus-visible {
            outline: none;
            box-shadow: inset 0 0 0 2px $color-primary;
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
}

.add-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: var(--pill-height);
    margin: 0;
    padding: 0 12px 0 8px;
    border: 1px solid $color-border;
    border-radius: calc(var(--pill-height) / 2);
    background: $color-background;
    color: $color-dark;
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    line-height: 18px;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    @media (hover: hover) {
        &:hover {
            background: $color-background-shade;
        }
    }

    &:active {
        background: $color-background-shade-darker;
    }

    &:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px $color-primary;
    }
}

.clear-button {
    flex: none;
    margin: 0 -8px 0 0;
    padding: 4px 8px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: $color-gray-4;
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    line-height: 18px;
    cursor: pointer;

    @media (hover: hover) {
        &:hover {
            background: $color-background-shade;
        }
    }

    &:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px $color-primary;
    }
}
</style>
