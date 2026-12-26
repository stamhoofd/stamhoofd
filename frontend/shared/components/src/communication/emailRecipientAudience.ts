import type { EmailRecipientSubfilter, StamhoofdFilter } from '@stamhoofd/structures';
import { ReceivableBalanceType } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { ConditionReader, RecipientConditionContext } from './emailRecipientConditions';
import { getObjects, isFilterObject, isNotNull, isNull, readFilter, readIds } from './emailRecipientConditions';
import { summarizeObjects } from './recipientObjects';

/**
 * Who gets the email out of the rows that were selected, such as “ouders van minderjarige leden”.
 * The email composer stores each of these choices as its own recipient filter, with a condition for the choice added to
 * the filter of the table.
 */
export type EmailRecipientAudience = {
    /** Lowercase, to use in a sentence. */
    name: string;
    /** The filter of the table, without the condition the composer added for this choice. */
    filter: StamhoofdFilter | null;
    /** The kind of rows in the table the filter is about, when the email is sent to another kind of recipient. */
    rows?: EmailRecipientFilterType;
};

type AgeOption = 'adults' | 'minors';

function hasOnlyKey(value: unknown, key: string): value is Record<string, unknown> {
    return isFilterObject(value) && Object.keys(value).length === 1 && key in value;
}

function readAgeOption(key: string, value: unknown): AgeOption | null {
    if (key === 'member' && hasOnlyKey(value, '$elemMatch') && hasOnlyKey(value.$elemMatch, 'age')) {
        return readAgeOption('age', value.$elemMatch.age);
    }
    if (key !== 'age') {
        return null;
    }
    if (hasOnlyKey(value, '$gt') && value.$gt === 17) {
        return 'adults';
    }
    if (hasOnlyKey(value, '$lt') && value.$lt === 18) {
        return 'minors';
    }
    return null;
}

/**
 * Takes the adults or minors option of the composer out of the filter. When the administrator filtered on the other age,
 * both stay in the filter: they contradict each other.
 */
function takeAgeOption(filter: StamhoofdFilter | null, context: RecipientConditionContext): { age: AgeOption | null; filter: StamhoofdFilter | null } {
    const ages: AgeOption[] = [];
    const reader: ConditionReader = (key, value) => {
        const age = readAgeOption(key, value);
        if (age === null) {
            return null;
        }
        ages.push(age);
        return [];
    };
    const { rest } = readFilter(filter, [reader], context);
    return new Set(ages).size === 1 ? { age: ages[0], filter: rest } : { age: null, filter };
}

function takeConditions(filter: StamhoofdFilter | null, isAudienceCondition: (key: string, value: unknown) => boolean, context: RecipientConditionContext): StamhoofdFilter | null {
    return readFilter(filter, [(key, value) => isAudienceCondition(key, value) ? [] : null], context).rest;
}

function getResponsibilityNames(ids: string[], context: RecipientConditionContext): string {
    const responsibilities = getObjects(ids, context.objects.responsibility, { singular: $t('onbekende functie'), plural: $t('onbekende functies') });
    return responsibilities.every(responsibility => responsibility.unknownAmount) ? $t('contactpersonen') : summarizeObjects(responsibilities);
}

/**
 * An email from the organizations table to the members with a responsibility there. The members table has a filter on
 * responsibilities with the same condition, but it always comes with the conditions of that table. Without them, both
 * go to the same members.
 */
function readOrganizationMembers(filter: unknown): { responsibilityIds: string[]; organizationFilter: StamhoofdFilter | null } | null {
    if (!hasOnlyKey(filter, 'responsibilities') || !hasOnlyKey(filter.responsibilities, '$elemMatch') || !isFilterObject(filter.responsibilities.$elemMatch)) {
        return null;
    }
    const { responsibilityId, endDate, organization, ...other } = filter.responsibilities.$elemMatch;
    const responsibilityIds = readIds(responsibilityId);
    // Without an end date the filter also matches responsibilities that ended
    if (!responsibilityIds || endDate !== null || Object.keys(other).length > 0) {
        return null;
    }
    return { responsibilityIds, organizationFilter: organization === undefined ? null : organization as StamhoofdFilter };
}

/**
 * The contacts of an organization with a payment or an outstanding balance, or the administrators of an organization.
 */
function getContactsName(subfilter: unknown, context: RecipientConditionContext): string {
    const contacts = $t('contactpersonen');
    if (!isFilterObject(subfilter)) {
        return contacts;
    }
    const { responsibilityId, meta, permissions } = subfilter;
    const ids = readIds(hasOnlyKey(meta, 'responsibilityIds') ? meta.responsibilityIds : responsibilityId);
    if (ids) {
        return getResponsibilityNames(ids, context);
    }

    if (hasOnlyKey(permissions, 'level') && permissions.level === PermissionLevel.Full) {
        return $t('hoofdbeheerders');
    }
    if (hasOnlyKey(permissions, '$or') && Array.isArray(permissions.$or) && permissions.$or.some(part => hasOnlyKey(part, 'accessRights') && hasOnlyKey(part.accessRights, '$elemMatch') && part.accessRights.$elemMatch === AccessRight.OrganizationFinanceDirector)) {
        return $t('beheerders met toegang tot de volledige boekhouding');
    }
    return contacts;
}

/**
 * Whether the payment is paid by an organization, or by someone else: the composer says it about the payment and about its items.
 */
function isPayerCondition(key: string, value: unknown): boolean {
    if (key === 'payingOrganizationId') {
        return isNull(value) || isNotNull(value);
    }
    if (key === 'balanceItemPayments') {
        return hasOnlyKey(value, '$elemMatch') && hasOnlyKey(value.$elemMatch, 'balanceItem') && hasOnlyKey(value.$elemMatch.balanceItem, 'payingOrganizationId')
            && isPayerCondition('payingOrganizationId', value.$elemMatch.balanceItem.payingOrganizationId);
    }
    return key === '$or' && Array.isArray(value) && value.length > 0 && value.every(part => isFilterObject(part) && Object.keys(part).length === 1 && Object.entries(part).every(([partKey, partValue]) => partKey !== '$or' && isPayerCondition(partKey, partValue)));
}

export function getEmailRecipientAudience(subfilter: EmailRecipientSubfilter, context: RecipientConditionContext): EmailRecipientAudience {
    const { type, filter } = subfilter;

    switch (type) {
        case EmailRecipientFilterType.Members:
        case EmailRecipientFilterType.RegistrationMembers: {
            const organizationMembers = readOrganizationMembers(filter);
            if (organizationMembers) {
                const { responsibilityIds, organizationFilter } = organizationMembers;
                return { name: $t('{contacts} van verenigingen', { contacts: getResponsibilityNames(responsibilityIds, context) }), filter: organizationFilter, rows: EmailRecipientFilterType.Organizations };
            }
            const { age, filter: rest } = takeAgeOption(filter, context);
            switch (age) {
                case 'adults': return { name: $t('volwassen leden'), filter: rest };
                case 'minors': return { name: $t('minderjarige leden'), filter: rest };
                case null: return { name: $t('leden'), filter: rest };
            }
        }
        // eslint-disable-next-line no-fallthrough
        case EmailRecipientFilterType.MemberParents:
        case EmailRecipientFilterType.RegistrationParents: {
            const { age, filter: rest } = takeAgeOption(filter, context);
            switch (age) {
                case 'adults': return { name: $t('ouders van volwassen leden'), filter: rest };
                case 'minors': return { name: $t('ouders van minderjarige leden'), filter: rest };
                case null: return { name: $t('ouders'), filter: rest };
            }
        }
        // eslint-disable-next-line no-fallthrough
        case EmailRecipientFilterType.MemberUnverified:
        case EmailRecipientFilterType.RegistrationUnverified: {
            const { age, filter: rest } = takeAgeOption(filter, context);
            switch (age) {
                case 'adults': return { name: $t('niet-geverifieerde adressen van volwassen leden'), filter: rest };
                case 'minors': return { name: $t('niet-geverifieerde adressen van minderjarige leden'), filter: rest };
                case null: return { name: $t('niet-geverifieerde adressen'), filter: rest };
            }
        }
        // eslint-disable-next-line no-fallthrough
        case EmailRecipientFilterType.Orders:
            return { name: $t('bestellers'), filter };
        case EmailRecipientFilterType.ReceivableBalances: {
            if (subfilter.subfilter) {
                return {
                    name: $t('{contacts} van verenigingen met een openstaand bedrag', { contacts: getContactsName(subfilter.subfilter, context) }),
                    filter: takeConditions(filter, (key, value) => key === 'objectType' && value === ReceivableBalanceType.organization, context),
                };
            }
            return {
                name: $t('leden met een openstaand bedrag'),
                filter: takeConditions(filter, (key, value) => key === 'objectType' && hasOnlyKey(value, '$neq') && value.$neq === ReceivableBalanceType.organization, context),
            };
        }
        case EmailRecipientFilterType.Documents:
            return { name: $t('leden met dit document'), filter };
        case EmailRecipientFilterType.Organizations:
            return { name: subfilter.subfilter ? $t('{contacts} van verenigingen', { contacts: getContactsName(subfilter.subfilter, context) }) : $t('beheerders van verenigingen'), filter };
        case EmailRecipientFilterType.WebshopDiscountCodes:
            return { name: $t('ontvangers van kortingscodes'), filter };
        case EmailRecipientFilterType.Payment:
            return { name: $t('betalers'), filter: takeConditions(filter, isPayerCondition, context) };
        case EmailRecipientFilterType.PaymentOrganization:
            return {
                name: $t('{contacts} van verenigingen met een betaling', { contacts: getContactsName(subfilter.subfilter, context) }),
                filter: takeConditions(filter, isPayerCondition, context),
            };
    }
    // A type added by a newer version
    return { name: $t('andere ontvangers'), filter };
}
