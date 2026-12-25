import type { ListRow, ListRowPill } from '#tables/classes/ListRow';
import type { EmailRecipient } from '@stamhoofd/structures';
import { isSoftEmailRecipientError } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export const emailRecipientListRow: ListRow<EmailRecipient> = {
    getTitle: getName,
    isDefaultField: column => column.enabled,
    getContent(recipient, fields) {
        const { sentAt } = recipient;
        const email = fields.text('email');
        const showSent = fields.has('sentAt');
        const failure = showSent && !sentAt ? getFailure(recipient) : undefined;
        const status = sentAt ? Formatter.time(sentAt) : $t('%1FQ');
        return {
            facts: [email === getName(recipient) ? '' : email],
            note: showSent && !failure ? status : '',
            pills: [failure, fields.has('notifications') ? getNotification(recipient) : undefined],
        };
    },
};

function getName({ name, email }: EmailRecipient): string {
    return name || email || $t('Onbekende ontvanger');
}

export function getFailure({ failError }: EmailRecipient): ListRowPill | undefined {
    if (!failError) {
        return;
    }
    const getLabel = () => {
        if (failError.hasCode('email_skipped_hard_bounce')) {
            return $t('%1FN');
        }
        if (failError.hasCode('email_skipped_spam')) {
            return $t('%1FO');
        }
        if (failError.hasCode('email_skipped_unsubscribed')) {
            return $t('Afgemeld');
        }
        return failError.human;
    };
    return { label: getLabel(), icon: 'canceled', variant: isSoftEmailRecipientError(failError) ? 'warning' : 'error' };
}

/** What happened after the message was sent. */
export function getNotification({ spamComplaintError, hardBounceError, softBounceError }: EmailRecipient): ListRowPill | undefined {
    if (spamComplaintError) {
        return { label: $t('Gemeld als spam'), icon: 'error', variant: 'error' };
    }
    if (hardBounceError) {
        return { label: $t('Definitief niet afgeleverd'), icon: 'error', variant: 'error' };
    }
    if (softBounceError) {
        return { label: $t('Niet afgeleverd'), icon: 'error', variant: 'warning' };
    }
}
