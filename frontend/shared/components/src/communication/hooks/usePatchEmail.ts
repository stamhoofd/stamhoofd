import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { Email } from '@stamhoofd/structures';
import { EmailPreview } from '@stamhoofd/structures';
import { confirmMissingUnsubscribeButton } from '../../email/confirmMissingUnsubscribeButton';

export function usePatchEmail() {
    const context = useContext();
    const auth = useAuth();
    const owner = useRequestOwner();

    async function patchEmail(email: EmailPreview, patch: AutoEncoderPatchType<EmailPreview> | AutoEncoderPatchType<Email>, query?: { allowMissingUnsubscribeButton: boolean }) {
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/email/' + email.id,
            query,
            body: patch,
            decoder: EmailPreview as Decoder<EmailPreview>,
            owner,
            shouldRetry: false,
        });

        email.deepSet(response.data);
    }

    /**
     * Patch the email with a status that sends it. Platform admins can choose to send it without an unsubscribe button.
     * Pass allowMissingUnsubscribeButton if they already chose that. Returns false if they chose not to.
     */
    async function sendEmail(email: EmailPreview, patch: AutoEncoderPatchType<EmailPreview> | AutoEncoderPatchType<Email>, { allowMissingUnsubscribeButton = false } = {}): Promise<boolean> {
        try {
            await patchEmail(email, patch, allowMissingUnsubscribeButton ? { allowMissingUnsubscribeButton } : undefined);
        } catch (e) {
            if (!(isSimpleError(e) || isSimpleErrors(e)) || !e.hasCode('missing_unsubscribe_button') || !auth.hasPlatformFullAccess()) {
                throw e;
            }

            if (!await confirmMissingUnsubscribeButton({ confirmText: $t('Toch versturen') })) {
                return false;
            }

            await patchEmail(email, patch, { allowMissingUnsubscribeButton: true });
        }
        return true;
    }

    return { patchEmail, sendEmail };
}
