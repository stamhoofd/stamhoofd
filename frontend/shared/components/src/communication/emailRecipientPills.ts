import type { EmailRecipientSubfilter, StamhoofdFilter } from '@stamhoofd/structures';
import { isEmptyFilter } from '@stamhoofd/structures';
import type { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { containsUnknownFilter, GroupUIFilter, GroupUIFilterMode } from '../filters/GroupUIFilter';
import type { UIFilter, UIFilterBuilder } from '../filters/UIFilter';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import { getUIFilterPill, readPillFilters } from '../filters/UIFilterPillData';
import { UnknownUIFilter } from '../filters/UnknownUIFilter';
import { getEmailRecipientAudience } from './emailRecipientAudience';
import type { RecipientConditionContext, RecipientConditionPill } from './emailRecipientConditions';
import { readImplicitRecipientConditions } from './emailRecipientConditions';
import type { EmailRecipientSummary } from './emailRecipientSource';
import { getAutomaticEmail, getEmailRecipientSummary, splitRecipientConditions } from './emailRecipientSource';
import type { RecipientObject } from './recipientObjects';

/**
 * Recipients of an email that were selected with the same filter.
 */
export type EmailRecipientSelection = {
    summary: EmailRecipientSummary;
    /** The search query and the filters that narrow down the recipients. */
    pills: UIFilterPillData[];
};

/**
 * One pill for everything of a filter that cannot be shown, such as a filter of an older version.
 */
function createOtherConditionsPill(): UIFilterPillData {
    return { icon: 'filter', name: $t('Andere voorwaarden'), visuals: [], interactive: [] };
}

function isUnreadable(filter: UIFilter): boolean {
    return filter instanceof UnknownUIFilter || (filter instanceof GroupUIFilter && containsUnknownFilter(filter));
}

/**
 * The filters on the member of a registration, without “Heeft bijhorend lid”: a registration always has one member.
 */
function unwrapMember(filter: UIFilter): UIFilter[] {
    if (filter instanceof GroupUIFilter && !filter.isInverted && filter.mode === GroupUIFilterMode.And && filter.builder.wrapper && 'member' in (filter.builder.wrapper as object)) {
        return filter.filters;
    }
    return [filter];
}

/**
 * The pills of a stored filter, read with the filters of a table. Never throws: a filter that cannot be read becomes
 * one “Andere voorwaarden” pill.
 * @param builder The main filter group of the table. Without it (the filters are not known here) nothing can be read.
 */
export function getStoredFilterPills(filter: EmailRecipientSubfilter['filter'], builder: UIFilterBuilder | null): UIFilterPillData[] {
    if (filter === null || filter === undefined || isEmptyFilter(filter)) {
        return [];
    }
    if (!builder) {
        return [createOtherConditionsPill()];
    }

    try {
        const filters = readPillFilters(filter, builder);
        if (!filters || filters.length === 0) {
            return [createOtherConditionsPill()];
        }
        const readable = filters.filter(f => !isUnreadable(f)).flatMap(unwrapMember);
        const pills = readable.map(getUIFilterPill);
        if (readable.length < filters.length) {
            pills.push(createOtherConditionsPill());
        }
        return pills;
    } catch (error) {
        console.error('Could not read the recipient filter of an email', error);
        return [createOtherConditionsPill()];
    }
}

function createSearchPill(search: string): UIFilterPillData {
    return { icon: 'search', name: `“${search}”`, visuals: [], interactive: [] };
}

/**
 * The pills of the search query and the filter of a table.
 * @param builder The main filter group of the table this kind of recipient is selected in, or null when it is not known.
 */
export function getEmailRecipientPills({ type, search, filter }: { type: EmailRecipientFilterType; search: string | null; filter: StamhoofdFilter | null }, builder: UIFilterBuilder | null, context: RecipientConditionContext): RecipientConditionPill[] {
    let implicit: ReturnType<typeof readImplicitRecipientConditions>;
    try {
        implicit = readImplicitRecipientConditions(type, filter, context);
    } catch (error) {
        console.error('Could not read the recipient filter of an email', error);
        implicit = { pills: [], rest: filter };
    }
    return [
        ...implicit.pills,
        ...(search?.trim() ? [createSearchPill(search.trim())] : []),
        ...getStoredFilterPills(implicit.rest, builder),
    ];
}

/**
 * The conditions of a filter that all have to match, to compare filters that are stored in a different shape.
 */
function getConditions(filter: unknown): unknown[] {
    if (filter === null || filter === undefined) {
        return [];
    }
    if (Array.isArray(filter)) {
        return filter.flatMap(getConditions);
    }
    if (typeof filter !== 'object') {
        return [filter];
    }
    return Object.entries(filter).flatMap(([key, value]) => key === '$and' ? getConditions(value) : [{ [key]: value as unknown }]);
}

/**
 * The selections of an email. The composer stores the same filter again for each kind of recipient, so recipients with
 * the same filter are one selection.
 */
export function getEmailRecipientSelections(subfilters: { subfilter: EmailRecipientSubfilter; builder: UIFilterBuilder | null }[], context: RecipientConditionContext): EmailRecipientSelection[] {
    const selections = new Map<string, { type: EmailRecipientFilterType; audiences: string[]; automatic: RecipientObject | null; source: RecipientConditionPill | null; pills: UIFilterPillData[] }>();
    for (const { subfilter, builder } of subfilters) {
        const { name, filter, rows } = getEmailRecipientAudience(subfilter, context);
        const conditions = getConditions(filter);
        const key = JSON.stringify([rows ?? null, subfilter.search?.trim() || null, conditions]);
        const selection = selections.get(key);
        if (selection) {
            if (!selection.audiences.includes(name)) {
                selection.audiences.push(name);
            }
            continue;
        }
        const automatic = getAutomaticEmail(subfilter.type, conditions);
        const split = automatic ? { source: null, pills: [] } : splitRecipientConditions(getEmailRecipientPills({ type: rows ?? subfilter.type, search: subfilter.search, filter }, rows ? (context.organizationBuilder ?? null) : builder, context));
        selections.set(key, { type: rows ?? subfilter.type, audiences: [name], automatic, ...split });
    }
    return [...selections.values()].map(({ pills, ...selection }) => ({
        summary: getEmailRecipientSummary({ ...selection, hasPills: pills.length > 0 }),
        pills,
    }));
}
