import { reportBrowserException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useContext } from '#hooks/useContext.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { EmailPreview } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { isRef, ref, unref } from 'vue';

export function useUpdateEmail(email: EmailPreview | Ref<EmailPreview>) {
    const updating = ref(false);
    const context = useContext();
    const owner = useRequestOwner();

    async function updateEmail() {
        if (updating.value) {
            return;
        }

        updating.value = true;

        try {
            const model = unref(email);
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/email/' + model.id,
                decoder: EmailPreview as Decoder<EmailPreview>,
                owner,
                shouldRetry: true,
            });

            model.deepSet(response.data);
            if (isRef(email)) {
                email.value = model;
            }
        } catch (e) {
            reportBrowserException('browser.components.use_update_email', e);
            console.error(e);
            if (!Request.isNetworkError(e)) {
                Toast.fromError(e).setHide(2000).show();
            }
        }

        updating.value = false;
    }

    return { updateEmail, updating };
}
