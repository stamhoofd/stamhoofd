<template>
    <STMenu :label="$t('%2J')">
        <template #prefix>
            <STMenuSearch v-model="query" :placeholder="$t('Filter op…')" />
        </template>
        <STMenuSection v-for="section of sections" :key="section.key" :title="section.title">
            <STMenuItem
                v-for="item of section.items"
                :key="item.key"
                :label="item.label"
                :icon="item.icon"
                :highlight="query"
                arrow
                @click="choose(item)"
            />
        </STMenuSection>
    </STMenu>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useShow } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSearch from '@stamhoofd/ui/overlays/STMenuSearch.vue';
import STMenuSection from '@stamhoofd/ui/overlays/STMenuSection.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref, toRaw } from 'vue';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { addFilterToGroup, combinesWithOr, removeFilterFromGroup, replaceFilterInGroup, wrapFilterInRelation } from './GroupUIFilterEditing';
import type { UIFilter, UIFilterBuilder, UIFilterSheetHandlers } from './UIFilter';

const props = defineProps<{
    /** The root filter of a table. A chosen filter is added to it, or edited when it already has one. */
    filter: GroupUIFilter;
}>();

type FilterSheetItem = {
    key: string;
    builder: UIFilterBuilder;
    /** The relation the builder is part of, for a search result inside a relation. */
    relation?: GroupUIFilterBuilder;
    label: string;
    icon: string;
};

type FilterSheetSection = {
    key: string;
    title?: string;
    items: FilterSheetItem[];
};

const show = useShow();
const query = ref('');

const builder = computed(() => props.filter.builder);
const advancedTitle = $t('%HQ');

// Builders have no id, so items get a key per builder that stays the same while searching
const builderKeys = new WeakMap<object, string>();
let nextKey = 0;
function keyOf(object: object) {
    let key = builderKeys.get(object);
    if (key === undefined) {
        key = String(nextKey++);
        builderKeys.set(object, key);
    }
    return key;
}

function toItem(filterBuilder: UIFilterBuilder, relation?: GroupUIFilterBuilder): FilterSheetItem {
    return {
        key: (relation ? keyOf(relation) + '-' : '') + keyOf(filterBuilder),
        builder: filterBuilder,
        relation,
        label: Formatter.capitalizeFirstLetter(filterBuilder.name),
        icon: filterBuilder.icon ?? 'filter',
    };
}

/** The groups of the builder in their order, with the filter group (and/or) at the start of the advanced filters. */
const allSections = computed<FilterSheetSection[]>(() => {
    const sections: FilterSheetSection[] = builder.value.creatableBuilderGroups.map((group, index) => ({
        key: 'group-' + index,
        title: group.title,
        items: group.builders.map(b => toItem(b)),
    }));
    const andOrGroup: FilterSheetItem = {
        key: 'and-or-group',
        builder: builder.value.andOrGroupBuilder,
        label: $t('Filtergroep (en/of)'),
        icon: 'category',
    };
    const advanced = sections.find(section => section.title === advancedTitle);
    if (advanced) {
        advanced.items.unshift(andOrGroup);
    } else {
        sections.push({ key: 'advanced', title: advancedTitle, items: [andOrGroup] });
    }
    return sections;
});

/** Relations whose filters show up in search results, one level deep. */
const relations = computed(() => {
    return builder.value.creatableBuilderGroups
        .flatMap(group => group.builders)
        .filter(b => b instanceof GroupUIFilterBuilder);
});

const sections = computed<FilterSheetSection[]>(() => {
    const search = query.value.trim().toLocaleLowerCase();
    if (!search) {
        return allSections.value;
    }
    const matches = (item: FilterSheetItem) => item.label.toLocaleLowerCase().includes(search);
    const results: FilterSheetSection[] = [
        { key: 'results', items: allSections.value.flatMap(section => section.items).filter(matches) },
        ...relations.value.map(relation => ({
            key: 'relation-' + keyOf(relation),
            title: Formatter.capitalizeFirstLetter(relation.name),
            items: relation.creatableBuilderGroups.flatMap(group => group.builders).map(b => toItem(b, relation)).filter(matches),
        })),
    ];
    return results.filter(section => section.items.length > 0);
});

/**
 * A filter that is already in the table and can be edited instead of adding a second one. Relations can be added more
 * than once, and a filter inside an "or" group is part of the filter group pill.
 */
function findExistingFilter(item: FilterSheetItem): UIFilter | undefined {
    if (item.relation || item.builder instanceof GroupUIFilterBuilder || combinesWithOr(props.filter)) {
        return undefined;
    }
    // The filters of a reactive group return their builder as a reactive proxy
    return props.filter.filters.find(f => toRaw(f.builder) === toRaw(item.builder));
}

async function choose(item: FilterSheetItem) {
    const existing = findExistingFilter(item);
    // Back in the list after applying, all filters show again to add the next one
    const applied = () => {
        query.value = '';
    };
    const filter = existing ?? item.builder.create();
    const handlers: UIFilterSheetHandlers = existing
        ? {
                saveHandler: (edited: UIFilter) => {
                    replaceFilterInGroup(props.filter, existing, edited);
                    applied();
                },
                deleteHandler: () => {
                    removeFilterFromGroup(props.filter, existing);
                    applied();
                },
            }
        : {
                saveHandler: (created: UIFilter) => {
                    addFilterToGroup(props.filter, item.relation ? wrapFilterInRelation(item.relation, created) : created);
                    applied();
                },
            };
    const editor = filter.getSheetComponent(handlers) ?? AsyncComponent(() => import('./UIFilterEditor.vue'), { filter, ...handlers });
    await show({ components: [editor] });
}
</script>
