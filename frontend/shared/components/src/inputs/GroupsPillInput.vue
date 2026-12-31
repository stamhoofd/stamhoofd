<template>
    <UIFilterPill v-if="model.length" ref="chosen" :label="builder.name" :pill="pill" :open="openSegment(filter)" data-testid="groups-pill" @click="(segment: FilterPillSegment, event: MouseEvent) => chooseGroups(segment, event)" @remove="clear" />
    <STButton v-else ref="add" variant="outline" size="small" icon="plus" data-testid="groups-add" @click="(event: MouseEvent) => chooseGroups('value', event)">
        {{ $t('Kies leeftijdsgroepen') }}
    </STButton>
</template>

<script setup lang="ts">
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { Group } from '@stamhoofd/structures';
import { GroupType, NamedObject } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import UIFilterPill from '../filters/components/UIFilterPill.vue';
import { filterSheetWidth, useEditFilterInGroup } from '../filters/components/useEditFilterInGroup';
import { useGroupsRelationFetcher } from '../filters/relation-fetchers/groups';
import type { RelationUIFilter } from '../filters/RelationUIFilter';
import { RelationFilterBuilder } from '../filters/RelationUIFilter';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import { getUIFilterPill } from '../filters/UIFilterPillData';

/**
 * Chooses age groups of the signed in organization like in a filter: a pill with the chosen groups, which opens a menu
 * to search and tick groups. The groups load per page, so it also works with hundreds of groups.
 */
const model = defineModel<NamedObject[]>({ required: true });

const props = defineProps<{
    /** The menu starts with the groups of this period. */
    defaultPeriodId: string;
}>();

const relationFetcher = useGroupsRelationFetcher()({ type: GroupType.Membership, defaultPeriodId: props.defaultPeriodId, showCount: false, keepObjects: true });
const builder = new RelationFilterBuilder<string>({ key: 'id', name: $t('%P4'), icon: 'group', relationFetcher });
const { openSegment, presentForPill } = useEditFilterInGroup();

const filter = builder.create();

const pill = computed<UIFilterPillData>(() => {
    const chosen = builder.create();
    chosen.values = getOptions();
    const { value, visuals } = getUIFilterPill(chosen);
    return { value, visuals, interactive: ['value'] };
});

function getOptions() {
    return model.value.map(group => ({ value: group.id, name: group.description ? `${group.name} (${group.description})` : group.name }));
}

async function chooseGroups(segment: FilterPillSegment, event: MouseEvent) {
    filter.values = getOptions();
    const root = filter.getSheetComponent({ saveHandler: changed => save(changed as RelationUIFilter<string>) });
    await presentForPill(filter, segment, event, new ComponentWithProperties(NavigationController, { root }), filterSheetWidth);
}

function clear() {
    model.value = [];
    returnFocus();
}

const chosen = useTemplateRef('chosen');
const add = useTemplateRef('add');

// The first chosen group replaces the button that opened the menu, so the sheet can't give the focus back to it
watch(() => openSegment(filter), (segment) => {
    if (!segment) {
        returnFocus();
    }
});

function returnFocus() {
    nextTick(() => {
        const focused = document.activeElement;
        if (focused && focused !== document.body && !focused.closest('.positionable-sheet')) {
            return;
        }
        const element = (chosen.value ?? add.value)?.$el as HTMLElement | undefined;
        const button = element?.matches('button') ? element : element?.querySelector('button');
        button?.focus({ preventScroll: true });
    }).catch(console.error);
}

function save({ values }: RelationUIFilter<string>) {
    model.value = values.map(({ value, name }) => {
        const group = relationFetcher.getLoadedObject(value);
        return group ? toNamedObject(group) : (model.value.find(g => g.id === value) ?? NamedObject.create({ id: value, name }));
    });
}

function toNamedObject(group: Group) {
    return NamedObject.create({
        id: group.id,
        name: group.settings.name.toString(),
        description: group.settings.period?.nameShort ?? '',
    });
}
</script>
