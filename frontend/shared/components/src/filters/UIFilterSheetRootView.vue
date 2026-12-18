<template>
    <STMenu :label="$t('%2J')">
        <template #prefix>
            <STMenuSearch v-model="query" :placeholder="$t('Filter op…')" />
        </template>
        <STMenuSection v-for="(section, sectionIndex) of sections" :key="sectionIndex" :title="section.title">
            <STMenuItem
                v-for="(item, itemIndex) of section.items"
                :key="itemIndex"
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
import { addFilterToGroup, replaceFilterInGroup, wrapFilterInRelation } from './GroupUIFilterEditing';
import type { UIFilter, UIFilterBuilder } from './UIFilter';

const props = defineProps<{
    /** The root filter of a table. A chosen filter is added to it, or edited when it already has one. */
    filter: GroupUIFilter;
}>();

type FilterSheetItem = {
    builder: UIFilterBuilder;
    /** The relation the builder is part of, for a search result inside a relation. */
    relation?: GroupUIFilterBuilder;
    label: string;
    icon: string;
};

type FilterSheetSection = {
    title?: string;
    items: FilterSheetItem[];
};

const show = useShow();
const query = ref('');

const builder = computed(() => props.filter.builder);
const advancedTitle = $t('%HQ');

function toItem(filterBuilder: UIFilterBuilder, relation?: GroupUIFilterBuilder): FilterSheetItem {
    return {
        builder: filterBuilder,
        relation,
        label: Formatter.capitalizeFirstLetter(filterBuilder.name),
        icon: filterBuilder.icon ?? 'filter',
    };
}

const andOrGroupItem = computed<FilterSheetItem>(() => ({
    builder: builder.value.andOrGroupBuilder,
    label: $t('Filtergroep (en/of)'),
    icon: 'category',
}));

/** The groups of the builder in their order, with the filter group (and/or) at the start of the advanced filters at the bottom. */
const allSections = computed<FilterSheetSection[]>(() => {
    const sections: FilterSheetSection[] = builder.value.creatableBuilderGroups.map(group => ({
        title: group.title,
        items: group.builders.map(b => toItem(b)),
    }));
    const last = sections.at(-1);
    if (last && last.title === advancedTitle) {
        last.items.unshift(andOrGroupItem.value);
    } else {
        sections.push({ title: advancedTitle, items: [andOrGroupItem.value] });
    }
    return sections;
});

/** Relations whose filters show up in search results, one level deep. */
const relations = computed(() => {
    return builder.value.creatableBuilderGroups
        .flatMap(group => group.builders)
        .filter((b): b is GroupUIFilterBuilder => b instanceof GroupUIFilterBuilder && b !== builder.value.andOrGroupBuilder);
});

const sections = computed<FilterSheetSection[]>(() => {
    const search = query.value.trim().toLocaleLowerCase();
    if (!search) {
        return allSections.value;
    }
    const matches = (item: FilterSheetItem) => item.label.toLocaleLowerCase().includes(search);
    const results: FilterSheetSection[] = [
        { items: allSections.value.flatMap(section => section.items).filter(matches) },
        ...relations.value.map(relation => ({
            title: Formatter.capitalizeFirstLetter(relation.name),
            items: relation.creatableBuilderGroups.flatMap(group => group.builders).map(b => toItem(b, relation)).filter(matches),
        })),
    ];
    return results.filter(section => section.items.length > 0);
});

/** A filter that is already in the table and can be edited instead of adding a second one. Relations can be added more than once. */
function findExistingFilter(item: FilterSheetItem): UIFilter | undefined {
    if (item.relation || item.builder instanceof GroupUIFilterBuilder) {
        return undefined;
    }
    // The filters of a reactive group return their builder as a reactive proxy
    return props.filter.filters.find(f => toRaw(f.builder) === toRaw(item.builder));
}

async function choose(item: FilterSheetItem) {
    const existing = findExistingFilter(item);
    const editor = existing
        ? AsyncComponent(() => import('./UIFilterEditor.vue'), {
                filter: existing,
                saveHandler: (edited: UIFilter) => replaceFilterInGroup(props.filter, existing, edited),
                deleteHandler: () => {
                    const index = props.filter.filters.indexOf(existing);
                    if (index !== -1) {
                        props.filter.filters.splice(index, 1);
                    }
                },
            })
        : AsyncComponent(() => import('./UIFilterEditor.vue'), {
                filter: item.builder.create(),
                saveHandler: (created: UIFilter) => addFilterToGroup(props.filter, item.relation ? wrapFilterInRelation(item.relation, created) : created),
            });
    await show({ components: [editor] });
}
</script>
