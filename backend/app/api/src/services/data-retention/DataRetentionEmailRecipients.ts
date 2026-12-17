import { SimpleErrors } from '@stamhoofd/common-errors';
import type { EmailRecipient } from '@stamhoofd/models';

/**
 * The recipient keeps that the email was sent (and whether it bounced, for the statistics of the email), but loses the
 * name and the email address. Bounce and error messages usually repeat the address, so it is removed from them too.
 */
export async function anonymizeEmailRecipients(recipients: EmailRecipient[]) {
    for (const recipient of recipients) {
        const remove = recipient.email ? createRemover(recipient.email) : (text: string) => text;

        recipient.firstName = null;
        recipient.lastName = null;
        recipient.email = null;
        recipient.replacements = [];
        recipient.failErrorMessage =
            recipient.failErrorMessage === null ? null : remove(recipient.failErrorMessage);
        recipient.hardBounceError =
            recipient.hardBounceError === null ? null : remove(recipient.hardBounceError);
        recipient.softBounceError =
            recipient.softBounceError === null ? null : remove(recipient.softBounceError);
        recipient.spamComplaintError =
            recipient.spamComplaintError === null ? null : remove(recipient.spamComplaintError);
        recipient.failError = recipient.failError
            ? removeFromErrors(recipient.failError, remove)
            : null;
        recipient.previousFailError = recipient.previousFailError
            ? removeFromErrors(recipient.previousFailError, remove)
            : null;
        await recipient.save();
    }
}

function createRemover(email: string) {
    const pattern = new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return (text: string) => text.replace(pattern, '');
}

function removeFromErrors(errors: SimpleErrors, remove: (text: string) => string): SimpleErrors {
    for (const error of errors.errors) {
        error.message = remove(error.message);
        if (error.human !== undefined) {
            error.human = remove(error.human);
        }
    }
    // A new object, so the changed column is saved
    return new SimpleErrors(...errors.errors);
}
