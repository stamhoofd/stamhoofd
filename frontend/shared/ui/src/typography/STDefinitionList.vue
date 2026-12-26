<template>
    <dl ref="list" class="st-definition-list" :data-size="size">
        <slot />
    </dl>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { provideDefinitionList } from './useDefinitionList.ts';
import { useLabelsNextToValues } from './useLabelsNextToValues.ts';

const props = withDefaults(defineProps<{
    /**
     * Small is for a few short values below the title of a row in an STList, or in the `footer` of an STDefinitionListItem
     * for the details of its value. It has the text style of a description, and in a row the color of the value above it. Large is for what people read at a glance,
     * such as a ticket: colored labels above large values, without icons.
     */
    size?: 'small' | 'medium' | 'large';
    /**
     * Stacked always places the label above the value, for questions written by users and long answers. The default only
     * does that in a list narrower than 400 px where a value does not fit next to its label.
     */
    layout?: 'default' | 'stacked';
}>(), {
    size: 'medium',
    layout: 'default',
});

defineSlots<{
    /** The STDefinitionListItem and STDefinitionListColumns rows. */
    default?(): any;
}>();

provideDefinitionList(props);

const list = useTemplateRef<HTMLElement>('list');
useLabelsNextToValues(list, () => props.size === 'medium');
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-definition-list {
    margin: 0;
    overflow-wrap: anywhere;

    &[data-size='medium'] {
        // The rows react to the width of the list, not of the window
        container: st-definition-list / inline-size;
    }

    &[data-size='medium'],
    &[data-size='large'] {
        // A list below a list continues it, such as the answers to extra questions
        & + & {
            border-top: $border-width-thin solid $color-border-lighter;
        }

        // The text of a view has no space below it, a title does
        p + & {
            padding-top: 8px;
        }
    }

    &[data-size='small'] {
        display: grid;
        // The minimum lines up the values of lists below each other, such as in the rows of an STList
        grid-template-columns: minmax(72px, max-content) minmax(0, 1fr);
        align-items: baseline;
        gap: 6px 12px;

        // STListItemTitle already has space below it, a description does not
        :not(h2, h3, h4) + & {
            padding-top: 8px;
        }
    }

    &:empty {
        display: none;
    }
}
</style>
