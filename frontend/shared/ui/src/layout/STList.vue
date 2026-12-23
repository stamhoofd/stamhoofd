<template>
    <SortableList v-if="draggable" :list="listModel" :item-key="itemKey" tag="div" class="st-list" :class="{'is-dragging': isDrag}" :data-card="inCardBody ? '' : undefined" :options="options" @start="onStart" @end="onEnd" @update="onUpdate">
        <template #item="{element, index}">
            <slot name="item" v-bind="{item: element as T, index}" />
        </template>
    </SortableList>
    <TransitionGroup v-else-if="withAnimation" tag="div" name="list" class="st-list" :data-card="inCardBody ? '' : undefined">
        <slot />
    </TransitionGroup>
    <div v-else class="st-list" :data-card="inCardBody ? '' : undefined">
        <slot />
    </div>
</template>

<script setup lang="ts" generic="T">
import Sortable from 'sortablejs';
import type { SortableEvent, SortableOptions } from 'sortablejs';
import { Sortable as SortableList } from 'sortablejs-vue3';
import { computed, nextTick, ref } from 'vue';
import { useParentElement } from '../hooks/useParentElement.ts';
import { useCard } from './useCard.ts';

const props = withDefaults(
    // props
    defineProps<{
        /** Enables the item slot and array v-model; dragging starts on a .drag handle. Cross-list reordering is not supported. */
        draggable?: boolean;
        group?: string;
        withAnimation?: boolean;
        itemKey?: string | ((item: T) => string | number | symbol);
    }>(),
    // default values
    {
        draggable: false,
        group: undefined,
        withAnimation: false,
        itemKey: 'id',
    },
);

const listModel = defineModel<T[]>({ default: () => [] });

// Only a list directly in the body of an STCard, not a list deeper in a form inside the card
const card = useCard();
const parentElement = card ? useParentElement() : null;
const inCardBody = computed(() => !!card?.body.value && parentElement?.value === card.body.value);

const options = computed<SortableOptions>(() => {
    return {
        animation: 200,
        group: props.group,
        handle: '.drag',
        ghostClass: 'is-dragging',
        forceFallback: true,
    };
});

const isDrag = ref(false);

const onStart = ({ item }: SortableEvent) => {
    isDrag.value = true;
    alignGhost(item);
};

/**
 * Sortable places the fallback ghost with position: fixed inside the list and only corrects for transformed ancestors.
 * An ancestor with `contain` (such as .st-view) also becomes its containing block, which offsets the ghost by that ancestor's position.
 */
function alignGhost(item: HTMLElement) {
    const ghost = Sortable.ghost;
    if (!ghost) {
        return;
    }
    const ghostRect = ghost.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    ghost.style.left = `${parseFloat(ghost.style.left) + itemRect.left - ghostRect.left}px`;
    ghost.style.top = `${parseFloat(ghost.style.top) + itemRect.top - ghostRect.top}px`;
}
const onEnd = () => {
    isDrag.value = false;
};

const onUpdate = async ({ from, to, oldIndex, newIndex, ...event }: SortableEvent) => {
    if (from !== to) {
        console.warn('Dragged between lists, not supported', from, to, event);

        // On firefox we need to cancel all click events that happen after a drag
        // otherwise it will click one of the elements that was dragged

        setTimeout(() => {
            isDrag.value = false;
        }, 100);
        return;
    }

    if (listModel.value !== undefined) {
        if (oldIndex !== undefined && newIndex !== undefined) {
            listModel.value = await moveItemInArray(listModel.value, oldIndex, newIndex);
        }
    }

    // On firefox we need to cancel all click events that happen after a drag
    // otherwise it will click one of the elements that was dragged

    setTimeout(() => {
        isDrag.value = false;
    }, 100);
};

const moveItemInArray = async <T>(array: T[], from: number, to: number) => {
    const copy = [...array];
    const item = copy.splice(from, 1)[0];

    return await nextTick(() => {
        copy.splice(to, 0, item);
        return copy;
    });
};
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-list {
    padding: 0;
    margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
    position: relative;

    .st-list > & {
        // Allow stacking if we need partial draggable area
        margin: 0;
    }

    // Directly in the body of an STCard: the rows have the padding of the card, so the list moves closer to its top and
    // bottom border. Below the header of the card, the list keeps its place. The doubled .st-list keeps the specificity
    // these rules had in STCard, so they still win over the margins that @stamhoofd/scss gives a list after other elements.
    &.st-list[data-card] {
        --st-list-padding: var(--st-card-list-padding, 15px);
        margin-top: var(--st-card-list-margin-top, -10px);
        margin-bottom: -10px;
    }

    // The classes the TransitionGroup (withAnimation) and Sortable (draggable) of the list put on its rows. The doubled
    // .st-list keeps the specificity these rules had with .st-list-item, so they win over the opacity and position of a
    // disabled or full-border STListItem.
    &.st-list > .list-move,
    &.st-list > .list-enter-active,
    &.st-list > .list-leave-active {
        transition: transform 0.2s, opacity 0.2s !important;
    }

    &.st-list > .list-enter-from,
    &.st-list > .list-leave-to {
        opacity: 0;
        transform: translateX(30px);
    }

    &.st-list > .list-leave-active {
        position: absolute;
    }

    &.st-list > .sortable-drag {
        opacity: 0.8 !important;
        cursor: grabbing !important;
    }

    +.style-button-bar {
        margin-top: 15px;
    }

    .icon.drag {
        cursor: grab;

        &:active {
            cursor: grabbing;
        }
    }

    &.is-dragging {
        * {
            cursor: grabbing !important;
        }
    }

}
</style>
