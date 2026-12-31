import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { CheckoutManager } from '../../classes/CheckoutManager';

/**
 * @returns whether the code is valid
 */
export async function applyEnteredCode(checkoutManager: CheckoutManager, code: string) {
    const isValid = await checkoutManager.applyCode(code);
    if (checkoutManager.checkout.discountCodes.find(c => c.code === code)?.onlyUnlocks) {
        // Such a code is not listed with the discounts, so nothing else shows that it worked
        Toast.success($t('Je code is toegepast. Ga terug naar het aanbod om te zien wat je ermee kan bestellen.')).show();
    }
    return isValid;
}
