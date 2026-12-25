import type { PropertyFilter, StamhoofdFilter } from '@stamhoofd/structures';
import { isEmptyFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { FilterPillCondition, FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import type { FilterOptionVisual } from './FilterOptionVisual';
import { GroupUIFilter, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceUIFilter, MultipleChoiceUIFilterMode } from './MultipleChoiceUIFilter';
import { RelationUIFilter } from './RelationUIFilter';
import type { UIFilter, UIFilterBuilder } from './UIFilter';
import { filterNamePrefixSeparator, hasOperatorChoice } from './UIFilter';
import { UnknownUIFilter } from './UnknownUIFilter';
import { withoutFilterName } from './withoutFilterName';

/**
 * A value in the menu that lists all values of a pill.
 */
export type ListedValue = FilterOptionVisual & {
    name: string;
    /** Gray text on the right, such as the number of an order. */
    rightText?: string;
};

/**
 * What an STFilterPill shows for one filter: its texts, the images, initials or icons of the selected values, and the parts with their own action.
 * What a click does and the open state are up to the caller.
 */
export type UIFilterPillData = {
    icon?: string;
    name?: string;
    namePrefix?: string;
    operator?: string;
    value?: string;
    conditions?: FilterPillCondition[];
    connector?: string;
    /** Images, initials or icons of the values named in the value text (at most two), shown before it. */
    visuals: FilterOptionVisual[];
    /** Every value when the pill counts the ones that do not fit (“+2”), so a read-only pill can list them. In groups: one per condition of a relation or filter group. */
    allValues?: ListedValue[][];
    /** The parts of the pill with their own action. A part that would open the same as another part is only text. */
    interactive: FilterPillSegment[];
};

/**
 * The pills of a stored filter: one pill per filter of the main group when it combines its filters with “and”,
 * otherwise one pill for the whole filter.
 */
export function getUIFilterPills(filter: StamhoofdFilter, builder: UIFilterBuilder): UIFilterPillData[] {
    const filters = readPillFilters(filter, builder);
    if (!filters) {
        return [{ name: $t('%bn'), visuals: [], interactive: [] }];
    }
    return filters.map(getUIFilterPill);
}

/**
 * The filters of a stored filter that each get a pill: the filters of the main group when it combines its filters
 * with “en”, otherwise the whole filter. Null when the builder cannot read the filter.
 */
export function readPillFilters(filter: StamhoofdFilter, builder: UIFilterBuilder): UIFilter[] | null {
    const uiFilter = builder.fromFilter(filter);
    if (!uiFilter) {
        return null;
    }
    const flattened = uiFilter.flatten();
    if (!flattened) {
        return [];
    }
    if (flattened instanceof GroupUIFilter && !flattened.builder.isRelation && !flattened.isInverted && flattened.mode === GroupUIFilterMode.And) {
        return flattened.filters;
    }
    return [flattened];
}

/**
 * Whether a question or questionnaire is always asked and always required: then it has no conditions to show.
 */
export function isAlwaysAskedAndRequired(filter: PropertyFilter) {
    return (filter.enabledWhen === null || isEmptyFilter(filter.enabledWhen)) && filter.requiredWhen !== null && isEmptyFilter(filter.requiredWhen);
}

export function getUIFilterPill(filter: UIFilter): UIFilterPillData {
    if (filter instanceof GroupUIFilter) {
        return getGroupPill(filter);
    }
    return {
        ...getPillTexts(filter),
        visuals: getVisuals(filter),
        allValues: getHiddenValues(filter),
        interactive: getInteractiveSegments(filter),
    };
}

/**
 * The texts of the pill of a filter that is not a group, also used for a condition of a relation or group pill, which shows no images.
 */
function getPillTexts(filter: UIFilter): Pick<UIFilterPillData, 'icon' | 'name' | 'namePrefix' | 'operator' | 'value'> {
    const [namePart, operatorPart, ...valueParts] = filter.styledDescription;
    const selectedOperator = operatorPart?.choices?.find(choice => choice.isSelected());
    const operator = selectedOperator ? (selectedOperator.short ?? selectedOperator.text) : operatorPart?.text;
    const name = splitName(filter.builder.namePrefix, namePart?.text ?? filter.builder.name);
    const options = getSelectedOptions(filter);
    // A filter that needs all of its values ("zijn A en B") says so; otherwise a comma reads as "of"
    const needsAll = filter instanceof MultipleChoiceUIFilter && filter.configuration.mode === MultipleChoiceUIFilterMode.And;
    const value = options ? summarizeValues(options.map(option => filter instanceof RelationUIFilter ? withoutFilterName(option.name, name.name) : option.name), needsAll ? ` ${$t('%M1')} ` : ', ') : valueParts.map(part => part.text).join('');

    return {
        icon: filter.builder.icon,
        ...name,
        operator: operator?.trim() || undefined,
        value: value.trim() || undefined,
    };
}

/**
 * The operator opens the list of operators when there is a choice, the value opens the editor of the filter.
 * The name has nothing of its own: you cannot change it. A filter that no builder can read can only be removed.
 */
function getInteractiveSegments(filter: UIFilter): FilterPillSegment[] {
    if (filter instanceof UnknownUIFilter) {
        return [];
    }
    if (hasOperatorChoice(filter)) {
        return ['operator', 'value'];
    }
    return ['value'];
}

/**
 * The selected values of a filter with a list of values to choose from.
 */
function getSelectedOptions(filter: UIFilter): ({ name: string } & FilterOptionVisual)[] | null {
    if (filter instanceof MultipleChoiceUIFilter) {
        return filter.selectedOptions;
    }
    if (filter instanceof RelationUIFilter) {
        return filter.values;
    }
    return null;
}

const hasVisual = (visual: FilterOptionVisual) => !!(visual.src || visual.image || visual.initials || visual.icon);

/**
 * The images, initials or icons of the values named in the text only, so they always fit next to it in a pill on a phone.
 */
function getVisuals(filter: UIFilter): FilterOptionVisual[] {
    if (filter instanceof RelationUIFilter) {
        // A value read from a stored filter, such as from the URL, only has its name and value: its image or initials
        // load through the relation fetcher
        return filter.values.slice(0, maxVisibleValues)
            .map(option => hasVisual(option) ? option : (filter.relationFetcher.getVisual(option.value) ?? option))
            .filter(hasVisual);
    }
    return getSelectedOptions(filter)?.slice(0, maxVisibleValues).filter(hasVisual) ?? [];
}

/**
 * All values of the filters whose text counts some of them, or undefined when the text names every value.
 */
function getHiddenValues(filter: UIFilter): UIFilterPillData['allValues'] {
    const filters = filter instanceof GroupUIFilter ? filter.filters.filter(child => !(child instanceof GroupUIFilter)) : [filter];
    const values = filters.map(child => getSelectedOptions(child) ?? []).filter(options => options.length > maxVisibleValues);
    return values.length > 0 ? values : undefined;
}

/**
 * Values shown in full before the others are counted (“Kapoenen, Welpen +2”).
 */
const maxVisibleValues = 2;

function summarizeValues(names: string[], separator: string) {
    const visible = names.slice(0, maxVisibleValues).join(separator);
    const hidden = names.length - maxVisibleValues;
    return hidden > 0 ? `${visible} +${hidden}` : visible;
}

/**
 * A relation pill (“Heeft” · historische inschrijving · conditions), a filter group “Niet” (“Niet” · conditions), or a filter group
 * without a name (“of” · conditions), with its filters as conditions.
 */
function getGroupPill(filter: GroupUIFilter): UIFilterPillData {
    const relation = filter.builder.isRelation;
    const connector = filter.mode === GroupUIFilterMode.And ? $t('%M1') : $t('%GT');
    // A filter group shows its en/of as the operator from its second condition: with one condition it combines nothing.
    // A filter group “Niet” only shows it in its popover, so the pill reads “Niet · conditions”.
    const showsConnector = !relation && !filter.isInverted && filter.filters.length > 1;
    return {
        icon: filter.builder.icon,
        // The operator comes first, so the lowercase name of the relation reads as a sentence
        operator: relation ? getRelationOperator(filter) : (showsConnector ? connector : undefined),
        name: relation ? filter.builder.name : (filter.isInverted ? $t('%aF4') : undefined),
        conditions: filter.filters.map(getCondition),
        connector,
        visuals: [],
        allValues: getHiddenValues(filter),
        // The operator switches Heeft/Heeft geen or en/of, the name and the conditions open the conditions
        interactive: relation || showsConnector ? ['operator', 'name', 'value'] : ['name', 'value'],
    };
}

/**
 * “Heeft” or “Heeft geen”: whether the members need a related object that matches the conditions, or must not have one.
 */
function getRelationOperator(filter: GroupUIFilter) {
    return filter.isInverted ? $t('%bO') : $t('%bN');
}

function getCondition(filter: UIFilter): FilterPillCondition {
    if (filter instanceof GroupUIFilter) {
        // A nested group or relation is too long to show inside the text of a pill
        const pill = getGroupPill(filter);
        return { name: pill.name ? [pill.operator, pill.name].filter(Boolean).join(' ') : '(…)' };
    }
    const pill = getPillTexts(filter);
    return { name: pill.name ?? '', operator: pill.operator, value: pill.value };
}

function splitName(namePrefix: string | undefined, name: string): { name: string; namePrefix?: string } {
    if (namePrefix && name.startsWith(namePrefix + filterNamePrefixSeparator)) {
        return { namePrefix, name: Formatter.capitalizeFirstLetter(name.slice(namePrefix.length + filterNamePrefixSeparator.length)) };
    }
    // Like in the list of filters: some builders have a lowercase name to use inside a sentence
    return { name: Formatter.capitalizeFirstLetter(name) };
}
