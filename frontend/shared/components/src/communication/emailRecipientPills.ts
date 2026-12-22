import type { EmailRecipientSubfilter } from '@stamhoofd/structures';
import { isEmptyFilter } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { containsUnknownFilter, GroupUIFilter } from '../filters/GroupUIFilter';
import type { UIFilter, UIFilterBuilder } from '../filters/UIFilter';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import { getUIFilterPill, readPillFilters } from '../filters/UIFilterPillData';
import { UnknownUIFilter } from '../filters/UnknownUIFilter';
import type { RecipientConditionContext } from './emailRecipientConditions';
import { readImplicitRecipientConditions, readRecipientContactPills } from './emailRecipientConditions';

/**
 * Who one part of the recipients of an email is, to show in the email overview.
 */
export type EmailRecipientPills = {
    type: EmailRecipientFilterType;
    /** The kind of recipient, such as “Leden” or “Ouders van leden”. */
    title: string;
    /** The search query and the filter the recipients were selected with, or one “Geen filter” pill when everyone gets the email. */
    pills: UIFilterPillData[];
    /** Who gets the email in each organization. Empty when the recipients are not the contacts of an organization. */
    contactPills: UIFilterPillData[];
};

export function getEmailRecipientTypeName(type: EmailRecipientFilterType): string {
    switch (type) {
        case EmailRecipientFilterType.Members: return $t('%1EH');
        case EmailRecipientFilterType.MemberParents: return $t('Ouders van leden');
        case EmailRecipientFilterType.MemberUnverified: return $t('Niet-geverifieerde adressen van leden');
        case EmailRecipientFilterType.RegistrationMembers: return $t('Leden van inschrijvingen');
        case EmailRecipientFilterType.RegistrationParents: return $t('Ouders van inschrijvingen');
        case EmailRecipientFilterType.RegistrationUnverified: return $t('Niet-geverifieerde adressen van inschrijvingen');
        case EmailRecipientFilterType.Orders: return $t('%1JX');
        case EmailRecipientFilterType.ReceivableBalances: return $t('%1aB');
        case EmailRecipientFilterType.Documents: return $t('%tw');
        case EmailRecipientFilterType.Organizations: return $t('%1HI');
        case EmailRecipientFilterType.WebshopDiscountCodes: return $t('%QM');
        case EmailRecipientFilterType.Payment: return $t('%1JH');
        case EmailRecipientFilterType.PaymentOrganization: return $t('%1Ln');
    }
    // A type added by a newer version
    return $t('%1Ek');
}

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
        const readable = filters.filter(f => !isUnreadable(f));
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
    return { icon: 'search', name: $t('%KC'), value: search, visuals: [], interactive: [] };
}

/**
 * Who one stored recipient filter of an email selects: the kind of recipient and the filter as pills.
 * @param builder The main filter group of the table this kind of recipient is selected in, or null when it is not known.
 */
export function getEmailRecipientPills(subfilter: EmailRecipientSubfilter, builder: UIFilterBuilder | null, context: RecipientConditionContext): EmailRecipientPills {
    const pills: UIFilterPillData[] = [];
    const search = subfilter.search?.trim();
    if (search) {
        pills.push(createSearchPill(search));
    }

    let implicit: ReturnType<typeof readImplicitRecipientConditions>;
    try {
        implicit = readImplicitRecipientConditions(subfilter.type, subfilter.filter, context);
    } catch (error) {
        console.error('Could not read the recipient filter of an email', error);
        implicit = { pills: [], rest: subfilter.filter };
    }
    pills.push(...implicit.pills, ...getStoredFilterPills(implicit.rest, builder));
    if (pills.length === 0) {
        // Everyone of this kind gets the email
        pills.push({ name: $t('%1cm'), visuals: [], interactive: [] });
    }

    let contactPills: UIFilterPillData[] = [];
    if (subfilter.subfilter !== null && subfilter.subfilter !== undefined && !isEmptyFilter(subfilter.subfilter)) {
        contactPills = readRecipientContactPills(subfilter.subfilter, context) ?? [createOtherConditionsPill()];
    }

    return {
        type: subfilter.type,
        title: getEmailRecipientTypeName(subfilter.type),
        pills,
        contactPills,
    };
}
