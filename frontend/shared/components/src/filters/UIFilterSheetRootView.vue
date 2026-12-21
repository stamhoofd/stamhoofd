<template>
    <STMenu :title="list ? listTitle : title" :label="$t('%2J')">
        <template #prefix>
            <STMenuSearch v-model="query" :placeholder="list ? $t('%KC') : $t('%aGf')" />
        </template>
        <STMenuSection v-for="section of sections" :key="section.key" :title="section.title">
            <STMenuItem
                v-for="item of section.items"
                :key="item.key"
                :value="item.key"
                :label="item.label"
                :description="item.description"
                :icon="item.icon"
                :highlight-range="item.match"
                arrow
                @click="choose(item)"
            />
        </STMenuSection>
    </STMenu>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { useDismiss, useNavigationController, useShow } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSearch from '@stamhoofd/ui/overlays/STMenuSearch.vue';
import STMenuSection from '@stamhoofd/ui/overlays/STMenuSection.vue';
import { isEqualFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref, toRaw } from 'vue';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { combinesWithOr, createFilterEditHandlers, oppositeMode, wrapFilterInRelation } from './GroupUIFilterEditing';
import type { MultipleChoiceUIFilter, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { MultipleChoiceFilterBuilder } from './MultipleChoiceUIFilter';
import type { UIFilter, UIFilterBuilder, UIFilterSheetHandlers } from './UIFilter';
import { filterNamePrefixSeparator } from './UIFilter';
import type { UIFilterBuilderGroup } from './UIFilterBuilderGroup';
import type { FilterSearchMatch } from './UIFilterSearch';
import { findFilterSearchMatch, matchesFilterSearch, matchesFilterSearchAtWordStart, minimumFilterSearchLengthInsideWord, normalizeFilterSearch } from './UIFilterSearch';

const props = withDefaults(defineProps<{
    /** The root filter of a table, or a relation or filter group. A chosen filter is added to it, or edited when it already has one. */
    filter: GroupUIFilter;
    /** Shown in the header, with a back arrow when there is a view to go back to. */
    title?: string;
    /**
     * For a relation or filter group inside the filter of a table: a chosen filter is one more condition that follows
     * its en/of. Without advanced filters, the filter group (en/of) is the last item of the list, not under a title.
     */
    nested?: boolean;
    /** For a new relation that is not in the table yet: called with `filter` after every change to its filters. */
    saveHandler?: ((filter: UIFilter) => void) | null;
    /**
     * A list of filters without a relation, such as the name filters of a member, to show instead of the filters of
     * `filter`. A chosen filter is still added to `filter`.
     */
    list?: GroupUIFilterBuilder | null;
    /** A chosen filter follows the en/of of `filter`, also “of”, for a list of conditions that shows its en/of choice. */
    followMode?: boolean;
    /**
     * Passed to the editor of the chosen filter, see UIFilterSheetHandlers. Also called instead of going back to this
     * list from an editor that changed the filter, such as a choice filter that saves every tick.
     */
    appliedHandler?: UIFilterSheetHandlers['appliedHandler'];
    /**
     * For the filters below + Filter of a relation or filter group, on top of its conditions: Toepassen, and Back or
     * Escape in an editor that changed the filter, close the sheet, so the new condition shows in the list below it.
     */
    closeWhenApplied?: boolean;
}>(), {
    title: undefined,
    nested: false,
    saveHandler: null,
    list: null,
    followMode: false,
    appliedHandler: null,
    closeWhenApplied: false,
});

type FilterSheetItem = {
    key: string;
    builder: UIFilterBuilder;
    /** The relation the builder is part of, for a search result inside a relation. */
    relation?: GroupUIFilterBuilder;
    label: string;
    description?: string;
    icon: string;
    /** The title of its group that the label leaves out. */
    leftOutOfLabel?: string;
    /** While searching: where the search matched the label, or null when it matched a keyword or the title of its group. */
    match?: FilterSearchMatch | null;
    /** A search result for one option of a choice filter (see searchOptions): choosing it adds a filter on that option. */
    option?: MultipleChoiceUIFilterOption;
};

type FilterSheetSection = {
    key: string;
    title?: string;
    items: FilterSheetItem[];
};

const show = useShow();
const dismiss = useDismiss();
const navigationController = useNavigationController();
const appliedHandler = props.appliedHandler ?? (props.closeWhenApplied ? () => dismiss({ force: true }) : null);
const query = ref('');

// In the root of a list, a new filter is added with “en”, also next to a filter group with “of”
const followsMode = props.nested || props.followMode;

const builder = computed(() => props.list ?? props.filter.builder);
const listTitle = computed(() => props.list ? Formatter.capitalizeFirstLetter(props.list.name) : undefined);
const andOrGroupKey = 'and-or-group';
const advancedTitle = $t('%HQ');

/**
 * A group of filters without a relation, such as Naam: it slides to its filters instead of adding a filter group.
 */
function isFilterList(filterBuilder: UIFilterBuilder): filterBuilder is GroupUIFilterBuilder {
    return filterBuilder instanceof GroupUIFilterBuilder && !filterBuilder.isRelation;
}

/** Inside a list, its filters are listed without the name of the list before them. */
function withoutNamePrefix(filterBuilder: UIFilterBuilder) {
    return withoutPrefix(filterBuilder.name, filterBuilder.namePrefix);
}

function withoutPrefix(name: string, prefix: string | undefined) {
    const prefixWithSeparator = prefix ? prefix + filterNamePrefixSeparator : null;
    return prefixWithSeparator && name.startsWith(prefixWithSeparator) ? name.slice(prefixWithSeparator.length) : name;
}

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

/**
 * In a group, such as a questionnaire, its filters are listed without the title of the group before their name, such as
 * “Allergieën” in “Medische fiche”. Search results of a list, such as a large questionnaire, are listed below the name
 * of that list, so their name leaves it out too, and they show the title of their group, such as a subcategory.
 */
function toItem(filterBuilder: UIFilterBuilder, { relation, groupTitle, inList }: {
    relation?: GroupUIFilterBuilder;
    groupTitle?: string;
    /** A filter of a list, such as a large questionnaire, shown in the search results outside that list. */
    inList?: boolean;
} = {}): FilterSheetItem {
    const name = props.list || inList ? withoutNamePrefix(filterBuilder) : withoutPrefix(filterBuilder.name, groupTitle);
    return {
        key: (relation ? keyOf(relation) + '-' : '') + keyOf(filterBuilder),
        builder: filterBuilder,
        relation,
        label: Formatter.capitalizeFirstLetter(name),
        leftOutOfLabel: !props.list && name !== filterBuilder.name ? groupTitle : undefined,
        description: filterBuilder.description || undefined,
        icon: filterBuilder.icon ?? 'filter',
    };
}

/** The groups of the builder in their order, with the filter group (and/or) at the end of the advanced filters, or at the end of the list. */
const allSections = computed<FilterSheetSection[]>(() => {
    const sections: FilterSheetSection[] = builder.value.creatableBuilderGroups.map((group, index) => ({
        key: 'group-' + index,
        title: group.title,
        items: group.builders.map(b => toItem(b, { groupTitle: group.title })),
    }));
    if (props.list) {
        return sections;
    }
    const andOrGroup: FilterSheetItem = {
        key: andOrGroupKey,
        builder: builder.value.andOrGroupBuilder,
        label: $t('%aEj'),
        icon: 'category',
    };
    // The last one: a questionnaire before it can have the same title
    const advanced = sections.findLast(section => section.title === advancedTitle);
    const lastSection = sections.at(-1);
    if (advanced) {
        advanced.items.push(andOrGroup);
    } else if (props.nested && lastSection && !lastSection.title) {
        lastSection.items.push(andOrGroup);
    } else {
        sections.push({ key: 'advanced', title: props.nested ? undefined : advancedTitle, items: [andOrGroup] });
    }
    return sections;
});

/** Relations whose filters show up in search results, one level deep. */
const relations = computed(() => {
    return builder.value.creatableBuilderGroups
        .flatMap(group => group.builders)
        .filter(b => b instanceof GroupUIFilterBuilder);
});

// Empty for a search of only spaces or hyphens, which shows all filters without highlighting
const search = computed(() => normalizeFilterSearch(query.value));

const sections = computed<FilterSheetSection[]>(() => {
    if (!search.value) {
        return allSections.value;
    }
    // The title of a group finds all its filters, such as the address filters for “adres”. Only from the start of a
    // word and from three characters, so a short search like “ge” does not show whole groups.
    const matchesGroupTitle = (groupTitle: string | undefined) => search.value.length >= minimumFilterSearchLengthInsideWord && groupTitle !== undefined && matchesFilterSearchAtWordStart(search.value, groupTitle);
    // The label only marks what matched in it, not a keyword or the title of its group. Search results have no group
    // titles, so a label without the title of its group shows that title below it, like “Medische fiche” below “Allergieën”.
    const withMatch = (item: FilterSheetItem): FilterSheetItem => ({ ...item, match: findFilterSearchMatch(search.value, item.label), description: item.description ?? item.leftOutOfLabel });
    const matches = (item: FilterSheetItem, groupTitle: string | undefined) => !!item.match || matchesGroupTitle(groupTitle) || matchesFilterSearch(search.value, item.builder.keywords ?? []);
    // The options of a choice filter that lists them in search results, under the name of that filter. Its name finds
    // all of them, like the title of a group.
    const optionSections = allSections.value
        .flatMap(section => section.items)
        .flatMap((item): FilterSheetSection[] => {
            const choiceBuilder = item.builder;
            if (!(choiceBuilder instanceof MultipleChoiceFilterBuilder) || !choiceBuilder.searchOptions) {
                return [];
            }
            const matchesName = matchesGroupTitle(item.label);
            const items = choiceBuilder.multipleChoiceOptions
                .map((option, index): FilterSheetItem => ({
                    key: item.key + '-option-' + index,
                    builder: choiceBuilder,
                    option,
                    label: option.name,
                    icon: option.icon ?? item.icon,
                    match: findFilterSearchMatch(search.value, option.name),
                }))
                .filter(option => !!option.match || matchesName);
            return [{ key: 'options-' + item.key, title: item.label, items }];
        });
    // A list inside a relation, such as a large questionnaire of the member, is not a step of its own: its filters are
    // listed with the name of the list (and of their subcategory) below them, and its name finds all of them
    const findInListOfRelation = (relation: GroupUIFilterBuilder, list: GroupUIFilterBuilder) => list.creatableBuilderGroups.flatMap(group => group.builders
        .map(b => withMatch({ ...toItem(b, { relation, inList: true }), leftOutOfLabel: b.namePrefix ?? list.name }))
        .filter(item => matches(item, group.title) || matchesGroupTitle(list.name)),
    );
    const findInRelation = (relation: GroupUIFilterBuilder, group: UIFilterBuilderGroup): FilterSheetItem[] => {
        const items: FilterSheetItem[] = [];
        for (const b of group.builders) {
            if (!isFilterList(relation) && isFilterList(b)) {
                items.push(...findInListOfRelation(relation, b));
                continue;
            }
            // A filter of a list is added as it is, a filter of a relation inside that relation
            const item = isFilterList(relation)
                ? withMatch(toItem(b, { groupTitle: group.title, inList: true }))
                : withMatch(toItem(b, { relation, groupTitle: group.title }));
            if (matches(item, group.title)) {
                items.push(item);
            }
        }
        return items;
    };
    const results: FilterSheetSection[] = [
        { key: 'results', items: allSections.value.flatMap(section => section.items.map(withMatch).filter(item => matches(item, section.title))) },
        ...optionSections,
        ...relations.value.map(relation => ({
            key: 'relation-' + keyOf(relation),
            title: Formatter.capitalizeFirstLetter(relation.name),
            items: relation.creatableBuilderGroups.flatMap(group => findInRelation(relation, group)),
        })),
    ];
    return results.filter(section => section.items.length > 0);
});

/**
 * A filter that is already in the table and can be edited instead of adding a second one. Relations can be added more
 * than once, and a filter inside an "or" group is part of the filter group pill. In a relation or filter group with
 * “of”, the same filter is often added again with another value, such as Gemeente is Gent of Gemeente is Brussel.
 */
function findExistingFilter(item: FilterSheetItem): UIFilter | undefined {
    if (item.relation || item.builder instanceof GroupUIFilterBuilder || combinesWithOr(props.filter)) {
        return undefined;
    }
    if (followsMode && props.filter.mode === GroupUIFilterMode.Or) {
        return undefined;
    }
    // The filters of a reactive group return their builder as a reactive proxy
    return props.filter.filters.find(f => toRaw(f.builder) === toRaw(item.builder));
}

/**
 * Saves an edited filter in the group. In a new relation, every change also saves the relation in the table.
 */
function createHandlers(item: FilterSheetItem, existing: UIFilter | undefined): UIFilterSheetHandlers {
    const relation = item.relation;
    const handlers = createFilterEditHandlers(props.filter, existing, {
        followMode: followsMode,
        wrap: relation ? edited => wrapFilterInRelation(relation, edited) : undefined,
        onChange: () => {
            // Back in the list, all filters show again to add the next one
            query.value = '';
            props.saveHandler?.(props.filter);
        },
    });
    return { ...handlers, appliedHandler };
}

function create(item: FilterSheetItem): UIFilter {
    const filter = item.builder.create();
    if (item.key === andOrGroupKey && filter instanceof GroupUIFilter) {
        // In the filters of a table, a new filter narrows the results, like “en”
        filter.mode = oppositeMode(followsMode ? props.filter.mode : GroupUIFilterMode.And);
    }
    return filter;
}

/**
 * Adds the option of a search result to the filter on its choice filter, or to a new one, and shows the options of that
 * filter with it ticked, to tick more.
 */
async function chooseOption(item: FilterSheetItem, option: MultipleChoiceUIFilterOption) {
    const found = findExistingFilter(item);
    // A filter with “is not” leaves its options out, so the option gets a filter of its own
    const existing = found && !found.isInverted ? found : undefined;
    const filter = (existing ?? item.builder.create()) as MultipleChoiceUIFilter;
    const handlers = createHandlers(item, existing);
    const sheet = filter.getSheetComponent(handlers);
    if (!sheet) {
        return;
    }
    provideBackFromEditor(sheet);
    if (!filter.selectedOptions.some(o => isEqualFilter(o.value, option.value))) {
        filter.selectedOptions = [...filter.selectedOptions, option];
        handlers.saveHandler(filter);
    }
    await show({ components: [sheet] });
}

async function choose(item: FilterSheetItem) {
    if (item.option) {
        await chooseOption(item, item.option);
        return;
    }
    if (item.key !== andOrGroupKey && isFilterList(item.builder)) {
        await show({
            components: [
                AsyncComponent(() => import('./UIFilterSheetRootView.vue'), {
                    filter: props.filter,
                    list: item.builder,
                    followMode: followsMode,
                    saveHandler: props.saveHandler,
                    appliedHandler,
                }),
            ],
        });
        return;
    }
    const existing = findExistingFilter(item);
    const filter = existing ?? create(item);
    const handlers = createHandlers(item, existing);
    if (!handlers.appliedHandler && filter instanceof GroupUIFilter && filter.builder.isRelation) {
        handlers.appliedHandler = showConditionsOfRelation(filter, handlers.saveHandler);
    }
    const sheet = filter.getSheetComponent(handlers);
    if (!sheet) {
        return;
    }
    provideBackFromEditor(sheet);
    await show({ components: [sheet] });
}

/**
 * Without an appliedHandler, such as in the filters of a table, a new relation shows its conditions once it has one,
 * like a new filter group: the filters of the relation and the editor of its first condition are replaced, and Back
 * goes to the filters before it.
 */
function showConditionsOfRelation(relation: GroupUIFilter, saveHandler: UIFilterSheetHandlers['saveHandler']) {
    const navigation = navigationController.value;
    const depth = navigation.components.length;
    return async () => {
        await navigation.push({
            components: [
                AsyncComponent(() => import('./UIFilterGroupSheetView.vue'), {
                    filter: relation,
                    title: Formatter.capitalizeFirstLetter(relation.builder.name),
                    saveHandler,
                }),
            ],
            replace: navigation.components.length - depth,
            reverse: true,
            force: true,
            // Back in the browser then goes to the filters, instead of bringing back the filters of the relation and the editor
            adjustHistory: false,
        });
    };
}

/**
 * Back, Escape and Backspace in an editor that changed the filter call appliedHandler, so they go where Toepassen
 * goes in one step instead of back to this list. The views that the editor opens itself still go back to the editor.
 */
function provideBackFromEditor(editor: ComponentWithProperties) {
    if (!appliedHandler) {
        return;
    }
    const navigation = navigationController.value;
    const depth = navigation.components.length;
    const before = JSON.stringify(props.filter.build());
    editor.provide.reactive_navigation_pop = async (options?: Parameters<typeof navigation.pop>[0]) => {
        if (navigation.components.length === depth + 1 && JSON.stringify(props.filter.build()) !== before) {
            await appliedHandler();
            return;
        }
        await navigation.pop(options);
    };
}
</script>
