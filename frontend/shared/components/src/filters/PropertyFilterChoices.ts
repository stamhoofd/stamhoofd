import type { StamhoofdFilter } from '@stamhoofd/structures';
import { isEmptyFilter, PropertyFilter } from '@stamhoofd/structures';
import { UIFilter } from './UIFilter';

/** For whom a questionnaire is optional, the choices in the dropdown of the “Optioneel” checkbox. */
export enum OptionalFor {
    Everyone = 'Everyone',
    Some = 'Some',
    /** The “Optioneel” checkbox is off: it is always required. */
    Nobody = 'Nobody',
}

/**
 * What the checkboxes “Enkel voor sommige leden” and “Optioneel” show for a PropertyFilter.
 * The conditions are stored filters; the view turns them into pills.
 */
export type PropertyFilterChoices = {
    /** The checkbox “Enkel voor sommige leden”. */
    onlySome: boolean;
    /** The conditions below “Enkel voor sommige leden”. */
    enabledConditions: StamhoofdFilter | null;
    optionalFor: OptionalFor;
    /** The conditions below “Voor sommige leden” of “Optioneel”: the opposite of requiredWhen. */
    optionalConditions: StamhoofdFilter | null;
};

export function hasConditions(filter: StamhoofdFilter | null): filter is StamhoofdFilter {
    return filter !== null && !isEmptyFilter(filter);
}

/**
 * Reads the checkboxes from a stored filter. A requiredWhen of the form “niet X” shows X. Any other requiredWhen Y shows
 * “niet Y”: the conditions view reads that as the opposite operator for one condition, or as a filter group “Niet”.
 */
export function readPropertyFilter(filter: PropertyFilter): PropertyFilterChoices {
    const enabledWhen = filter.enabledWhen;
    const requiredWhen = filter.requiredWhen;

    let optionalFor = OptionalFor.Some;
    if (requiredWhen === null) {
        optionalFor = OptionalFor.Everyone;
    } else if (isEmptyFilter(requiredWhen)) {
        optionalFor = OptionalFor.Nobody;
    }

    return {
        onlySome: hasConditions(enabledWhen),
        enabledConditions: hasConditions(enabledWhen) ? enabledWhen : null,
        optionalFor,
        optionalConditions: optionalFor === OptionalFor.Some ? UIFilter.invertFilter(requiredWhen) : null,
    };
}

/**
 * Builds the stored filter from the checkboxes. A checked box without conditions is the same as an unchecked box.
 */
export function buildPropertyFilter(choices: PropertyFilterChoices): PropertyFilter {
    const enabledWhen = choices.onlySome && hasConditions(choices.enabledConditions) ? choices.enabledConditions : null;

    let requiredWhen: StamhoofdFilter | null = {};
    if (choices.optionalFor === OptionalFor.Everyone) {
        requiredWhen = null;
    } else if (choices.optionalFor === OptionalFor.Some && hasConditions(choices.optionalConditions)) {
        requiredWhen = UIFilter.invertFilter(choices.optionalConditions);
    }

    return new PropertyFilter(enabledWhen, requiredWhen);
}
