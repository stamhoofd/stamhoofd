import type { Decoder } from '@stamhoofd/common-encoding';
import { ObjectData, VersionBox, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import type { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { reportException } from '@stamhoofd/common-errors';
import type { DiscountCode } from '@stamhoofd/structures';
import { Checkout, Version, WebshopAuthType } from '@stamhoofd/structures';
import { WebshopCustomer } from '@stamhoofd/structures/webshops/WebshopCustomer.js';
import { Formatter } from '@stamhoofd/utility';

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

    /** These requests run one after the other: each one starts from the codes the previous one returned */
    private customerRequest: Promise<unknown> = Promise.resolve();

    /** Reserved codes the customer removed, which are not applied automatically again */
    private removedCodes = new Set<string>();

    constructor($webshopManager: WebshopManager) {
        this.$webshopManager = $webshopManager;
        $webshopManager.setDiscountCodes(this.checkout.discountCodes);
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

    get dependsOnCustomer() {
        const { webshop, preview, $context } = this.$webshopManager;
        const isKnownCustomer = webshop.meta.authType === WebshopAuthType.Required && $context.isComplete() && !preview;
        return this.checkout.discountCodes.length > 0 || isKnownCustomer;
    }

    /**
     * Checks what depends on the customer: the codes they entered, the codes that are reserved for them, and what they
     * ordered earlier.
     *
     * @returns whether something can be changed: the cart has to be validated again
     */
    async updateCustomer(): Promise<boolean> {
        if (!this.dependsOnCustomer) {
            return false;
        }
        try {
            await this.loadCustomer();
            return true;
        } catch (e) {
            // ignore
            return false;
        }
    }

    /**
     * @returns whether the code is valid
     */
    async applyCode(code: string) {
        this.removedCodes.delete(code);
        await this.loadCustomer(code);
        return !!this.checkout.discountCodes.find(c => c.code === code);
    }

    removeCode(discountCode: DiscountCode) {
        this.removedCodes.add(discountCode.code);
        this.setDiscountCodes(this.checkout.discountCodes.filter(c => c.id !== discountCode.id));
    }

    private async loadCustomer(addedCode?: string) {
        const load = async () => {
            const getCodes = () => this.checkout.discountCodes.map(c => c.code);
            let codes: string[];
            let customer: WebshopCustomer;
            do {
                codes = getCodes();
                customer = await this.fetchCustomer(Formatter.uniqueArray(addedCode ? [addedCode, ...codes] : codes));
                // Again when a code was removed, or the cart was cleared, in the meantime
            } while (getCodes().join() !== codes.join());
            if (!this.$webshopManager.preview) {
                this.$webshopManager.setOrderedAmounts(customer.orderedAmounts);
            }
            this.setDiscountCodes(customer.discountCodes.filter(c => !this.removedCodes.has(c.code)));
        };
        const request = this.customerRequest.then(load);
        this.customerRequest = request.catch(() => {});
        await request;
    }

    private async fetchCustomer(codes: string[]) {
        const response = await this.$webshopManager.optionalAuthenticatedServer.request({
            method: 'POST',
            path: '/webshop/' + this.$webshopManager.webshop.id + '/customer',
            body: codes,
            decoder: WebshopCustomer as Decoder<WebshopCustomer>,
        });
        return response.data;
    }

    private setDiscountCodes(discountCodes: DiscountCode[]) {
        this.checkout.discountCodes = discountCodes;
        this.$webshopManager.setDiscountCodes(discountCodes);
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
        this.removedCodes.clear();
        this.setDiscountCodes([]);
    }
}
