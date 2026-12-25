import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { Formatter } from '@stamhoofd/utility';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import type { RecipientConditionPill, RecipientSourceKind } from './emailRecipientConditions';
import { isFilterObject } from './emailRecipientConditions';
import type { RecipientObject } from './recipientObjects';
import { summarizeObjects } from './recipientObjects';

/**
 * The answer to who gets an email: the group, webshop or document they were selected in, and who of them gets it.
 */
export type EmailRecipientSummary = {
    /** What the recipients were selected in, such as a group. Who gets the email when there is nothing else to say. */
    title: string;
    /** Who of them gets the email, such as “Leden en ouders”. */
    description?: string;
    /** The groups, webshops or templates in the title, with their images. */
    objects: RecipientObject[];
};

/**
 * The most specific one comes first: the members of a group are always in one period too.
 */
const sourceOrder: RecipientSourceKind[] = ['selection', 'group', 'webshop', 'template', 'tag', 'period'];

/**
 * Splits the conditions of a filter in the table it was made in, and the pills that narrow it down.
 */
export function splitRecipientConditions(conditions: RecipientConditionPill[]): { source: RecipientConditionPill | null; pills: UIFilterPillData[] } {
    const kind = sourceOrder.find(kind => conditions.some(pill => pill.source?.kind === kind));
    const source = conditions.find(pill => kind && pill.source?.kind === kind) ?? null;
    // The names of the selected rows say enough without the group or period they were selected in
    const isImplied = (pill: RecipientConditionPill) => kind === 'selection' && !!pill.source;
    return { source, pills: conditions.filter(pill => pill !== source && !isImplied(pill)) };
}

const memberTypes = new Set<EmailRecipientFilterType>([
    EmailRecipientFilterType.Members,
    EmailRecipientFilterType.MemberParents,
    EmailRecipientFilterType.MemberUnverified,
    EmailRecipientFilterType.RegistrationMembers,
    EmailRecipientFilterType.RegistrationParents,
    EmailRecipientFilterType.RegistrationUnverified,
]);

/**
 * “volwassen leden” and “ouders van minderjarige leden” as one text.
 */
function joinAudiences(audiences: string[]): string {
    return Formatter.joinLast(audiences, ', ', ` ${$t('%M1')} `);
}

/**
 * @param type The kind of rows in the table.
 * @param hasPills Whether filters are shown next to it: then not everyone gets the email.
 */
export function getEmailRecipientSummary({ type, audiences, source, hasPills, automatic }: { type: EmailRecipientFilterType; audiences: string[]; source: RecipientConditionPill | null; hasPills: boolean; automatic: RecipientObject | null }): EmailRecipientSummary {
    const audience = joinAudiences(audiences);
    if (automatic) {
        return { title: automatic.name, description: $t('Automatisch verstuurd naar {recipients}', { recipients: audience }), objects: [automatic] };
    }
    if (source?.source && source.source.kind !== 'period') {
        const { objects } = source.source;
        const parentNames = Formatter.uniqueArray(objects.flatMap(object => object.parentName ?? []));
        const isSingleOrder = type === EmailRecipientFilterType.Orders && source.source.kind === 'selection' && objects.length === 1;
        const recipients = isSingleOrder ? $t('Besteller') : Formatter.capitalizeFirstLetter(audience);
        return {
            title: source.name ?? summarizeObjects(objects),
            description: parentNames.length === 1 ? $t('{recipients} van {webshop}', { recipients, webshop: parentNames[0] }) : recipients,
            objects,
        };
    }
    const recipients = memberTypes.has(type) && !hasPills ? $t('Alle {recipients}', { recipients: audience }) : Formatter.capitalizeFirstLetter(audience);
    // Without anything they were selected in, who gets the email is all there is to say
    if (!source?.name) {
        return { title: recipients, objects: [] };
    }
    const isUnknown = source.source?.objects.some(object => object.unknownAmount);
    return { title: isUnknown ? source.name : $t('Werkjaar {period}', { period: source.name }), description: recipients, objects: [] };
}

/**
 * The emails about outstanding balances that are sent automatically (the balanceEmails cron). Only their filter has
 * conditions on the reminders that were sent before, so they are described instead of shown as pills.
 * Null for another email.
 * @param conditions The conditions of the filter that all have to match.
 */
export function getAutomaticEmail(type: EmailRecipientFilterType, conditions: unknown[]): RecipientObject | null {
    if (type !== EmailRecipientFilterType.ReceivableBalances) {
        return null;
    }
    for (const condition of conditions) {
        if (!isFilterObject(condition)) {
            continue;
        }
        if (Array.isArray(condition.$or) && condition.$or.some(part => isFilterObject(part) && part.reminderAmountIncreased === true)) {
            return { name: $t('Nieuw openstaand bedrag'), icon: 'notification' };
        }
        if ('reminderEmailCount' in condition) {
            return { name: $t('Herinnering openstaand bedrag'), icon: 'clock' };
        }
    }
    return null;
}
