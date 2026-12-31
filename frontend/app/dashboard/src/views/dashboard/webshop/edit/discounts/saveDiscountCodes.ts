import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { PrivateDiscountCode } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const batchSize = 200;

/**
 * Saves the codes in several requests, because one request with thousands of codes takes too long.
 *
 * @param afterSave also called for the codes that were saved before a request failed
 */
export async function saveDiscountCodes({ context, webshopId, patch, owner, afterSave }: {
    context: SessionContext;
    webshopId: string;
    patch: PatchableArrayAutoEncoder<PrivateDiscountCode>;
    owner: any;
    afterSave: (discountCodes: PrivateDiscountCode[], deleted: { id: string }[]) => void;
}) {
    const { changes } = patch;
    const saved: PrivateDiscountCode[] = [];
    const deleted: { id: string }[] = [];
    const toast = changes.length > batchSize ? new Toast($t('Kortingscodes opslaan...'), 'spinner').setHide(null).setProgress(0).show() : null;

    try {
        for (let start = 0; start < changes.length; start += batchSize) {
            const batch: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray(changes.slice(start, start + batchSize));
            const response = await context.authenticatedServer.request({
                method: 'PATCH',
                path: `/webshop/${webshopId}/discount-codes`,
                body: batch,
                shouldRetry: false,
                owner,
                timeout: 60 * 1000,
                decoder: new ArrayDecoder(PrivateDiscountCode as Decoder<PrivateDiscountCode>),
            });
            saved.push(...response.data);
            deleted.push(...batch.getDeletes().map(id => ({ id })));
            toast?.setProgress(Math.min(1, (start + batchSize) / changes.length));
        }
    } catch (e) {
        const savedCount = saved.length + deleted.length;
        if (savedCount > 0) {
            Toast.warning($t('Het is maar voor {saved} van de {total} kortingscodes gelukt.', { saved: Formatter.integer(savedCount), total: Formatter.integer(changes.length) })).show();
        }
        throw e;
    } finally {
        toast?.hide();
        if (saved.length > 0 || deleted.length > 0) {
            afterSave(saved, deleted);
        }
    }
}
