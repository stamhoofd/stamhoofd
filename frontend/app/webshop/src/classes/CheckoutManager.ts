import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, ObjectData, VersionBox, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import type { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { reportException } from '@stamhoofd/common-errors';
import { Checkout, DiscountCode, Version } from '@stamhoofd/structures';

import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { logger } from '../logger';
import type { WebshopManager } from './WebshopManager';

/**
 * Convenient access to the organization of the current session
 */
export class CheckoutManager {
    private _checkout: Checkout | null = null;

    /**
     * Cart error from the backend that the bulk details step should show per item after navigating back to it
     */
    pendingCartError: SimpleError | SimpleErrors | null = null;

    $webshopManager: WebshopManager;

    constructor($webshopManager: WebshopManager) {
        this.$webshopManager = $webshopManager;
    }

    saveCart() {
        this.saveCheckout();
    }

    get checkout() {
        if (!this._checkout) {
            this._checkout = this.loadCheckout();
        }
        return this._checkout;
    }

    get cart() {
        return this.checkout.cart;
    }

    async validateCodes() {
        if (this.checkout.discountCodes.length === 0) {
            return;
        }
        try {
            // Validate code
            const response = await this.$webshopManager.optionalAuthenticatedServer.request({
                method: 'POST',
                path: '/webshop/' + this.$webshopManager.webshop.id + '/discount-codes',
                body: this.checkout.discountCodes.map(c => c.code),
                decoder: new ArrayDecoder(DiscountCode as Decoder<DiscountCode>),
            });

            this.checkout.discountCodes = response.data;
            this.checkout.update(this.$webshopManager.webshop);
            this.saveCheckout();
        } catch (e) {
            // ignore
        }
    }

    async applyCode(code: string) {
        const toast = new Toast($t('%NX'), 'spinner').setHide(null).show();

        try {
            // Validate code
            const response = await this.$webshopManager.optionalAuthenticatedServer.request({
                method: 'POST',
                path: '/webshop/' + this.$webshopManager.webshop.id + '/discount-codes',
                body: [...this.checkout.discountCodes.map(c => c.code), code],
                decoder: new ArrayDecoder(DiscountCode as Decoder<DiscountCode>),
            });

            this.checkout.discountCodes = response.data;
            this.checkout.update(this.$webshopManager.webshop);
            this.saveCheckout();

            if (this.checkout.discountCodes.find(c => c.code === code)) {
                new Toast($t('%Xd'), 'success primary').setHide(10 * 1000).show();
                return true;
            } else {
                new Toast($t('%Xe') + ' ' + code, 'red error').setHide(10 * 1000).show();
                return false;
            }
        } finally {
            toast.hide();
        }
    }

    removeCode(discountCode: DiscountCode) {
        this.checkout.discountCodes = this.checkout.discountCodes.filter(c => c.id !== discountCode.id);
        this.checkout.update(this.$webshopManager.webshop);
        this.saveCheckout();
    }

    loadCheckout() {
        // A preview starts empty and doesn't touch the cart of the visitor
        if (this.$webshopManager.preview) {
            return new Checkout();
        }
        try {
            const json = localStorage.getItem(this.$webshopManager.webshop.id + '-checkout');
            if (json) {
                const obj = JSON.parse(json);
                const versionBox = new VersionBoxDecoder(Checkout as Decoder<Checkout>).decode(new ObjectData(obj, { version: Version }));
                return versionBox.data;
            }
        } catch (e) {
            if (!(e instanceof SyntaxError)) void reportException({ error: e, boundary: 'browser.webshop.checkout_restore', logger });
            console.error('Failed to load cart');
            console.error(e);
        }
        return new Checkout();
    }

    saveCheckout() {
        try {
            this.checkout.update(this.$webshopManager.webshop);
            if (this.$webshopManager.preview) {
                return;
            }
            const data = new VersionBox(this.checkout).encode({ version: Version });
            const json = JSON.stringify(data);
            localStorage.setItem(this.$webshopManager.webshop.id + '-checkout', json);
        } catch (e) {
            void reportException({ error: e, boundary: 'browser.webshop.checkout_save', logger });
            console.error('Failed to save cart');
            console.error(e);
        }
    }

    clear() {
        this.cart.clear();
        this.checkout.discountCodes = [];
        this.saveCheckout();
    }
}
