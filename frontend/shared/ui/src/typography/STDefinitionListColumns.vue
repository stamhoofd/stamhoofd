<template>
    <STDefinitionListItem v-if="visibleItems.length === 1" :label="visibleItems[0].label" :value="visibleItems[0].value">
        <template v-if="$slots.footer" #footer>
            <slot name="footer" />
        </template>
    </STDefinitionListItem>
    <div v-else-if="visibleItems.length" class="st-definition-list-columns" :data-size="list.size" :data-layout="list.layout" :data-columns="columns">
        <template v-for="(item, index) of visibleItems" :key="index">
            <dt :style="getPosition(index, 1)">
                {{ item.label }}
            </dt>
            <dd :style="getPosition(index, 2)">
                {{ item.value }}
            </dd>
        </template>
        <dd v-if="$slots.footer" class="st-definition-list-columns-footer">
            <slot name="footer" />
        </dd>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import STDefinitionListItem from './STDefinitionListItem.vue';
import { useDefinitionList } from './useDefinitionList.ts';

const props = defineProps<{
    /** Two to four short values that belong together, such as the row and seat of a ticket. The labels are already translated. A single value looks like an STDefinitionListItem. */
    items: { label: string; value?: string | null }[];
}>();

defineSlots<{
    /** Belongs to all the values, such as a text button that shows the seat on the seating plan. */
    footer?(): any;
}>();

const list = useDefinitionList();
const visibleItems = computed(() => props.items.filter(item => item.value));
// More than three values do not fit next to each other on a phone
const columns = computed(() => visibleItems.value.length > 3 ? 2 : visibleItems.value.length);

/** Every label with its value below it is one cell. */
function getPosition(index: number, line: 1 | 2) {
    return { gridColumn: index % columns.value + 1, gridRow: Math.floor(index / columns.value) * 2 + line };
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-definition-list-columns {
    display: grid;
    // As wide as their value: a long word only breaks when the columns do not fit
    grid-auto-columns: auto;
    column-gap: 24px;
    padding: 10px 0;
    overflow-wrap: anywhere;

    &:not(:first-child) {
        border-top: $border-width-thin solid $color-border-lighter;
    }

    &[data-size='medium'][data-layout='default'] {
        @container st-definition-list (min-width: 400px) {
            // The second column lines up with the values of the other rows
            grid-template-columns: clamp(140px, 33%, 240px);
        }
    }

    &[data-size='small'] {
        grid-column: 1 / -1;
        padding: 0;
        border-top: 0;
    }
}

dt {
    color: $color-dark-lighter;
    font-size: 13px;
    font-weight: $font-weight-default;
    line-height: 1.5;
}

dd {
    margin: 2px 0 0;
    color: $color-dark;
    font-size: 15px;
    font-weight: $font-weight-default;
    line-height: 1.45;
    white-space: pre-line;
    -webkit-user-select: text;
    user-select: text;
}

[data-size='small'] > dd {
    font-size: 13px;
    line-height: 1.5;
}

[data-size='large'] {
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

.st-definition-list-columns > .st-definition-list-columns-footer {
    // Without a row it comes after the last value
    margin-top: 6px;
    white-space: normal;
}

.st-definition-list-columns[data-columns='2'] > .st-definition-list-columns-footer {
    grid-column: 1 / span 2;
}

.st-definition-list-columns[data-columns='3'] > .st-definition-list-columns-footer {
    grid-column: 1 / span 3;
}
</style>
