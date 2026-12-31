import type { Decoder } from '@stamhoofd/common-encoding';
import { ColorHelper } from '@stamhoofd/components/ColorHelper.ts';
import { setFavicon } from '@stamhoofd/components/helpers/favicon.ts';
import { forceWebshopOpenForPreview } from '@stamhoofd/components/webshops/webshopPreview.ts';
import { NetworkManager } from '@stamhoofd/networking/NetworkManager';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { DiscountCode, Platform } from '@stamhoofd/structures';
import { DarkMode, Webshop } from '@stamhoofd/structures';
import type { OrderedAmount } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { toRaw } from 'vue';

/**
 * Convenient access to the organization of the current session
 */
export class WebshopManager {
    /**
     * Includes the hidden products and seats that are unlocked by the discount codes of the visitor
     */
    webshop!: Webshop;

    /** The webshop as we got it, without what the codes unlock */
    private originalWebshop!: Webshop;
    private discountCodes: DiscountCode[] = [];

    $context: SessionContext;
    platform: Platform;

    get organization() {
        return this.$context.organization!;
    }

    /**
     * Shown as a preview in the dashboard: the webshop comes from the dashboard, is always shown as open and nothing
     * can be ordered
     */
    preview: boolean;

    constructor($context: SessionContext, platform: Platform, webshop: Webshop, { preview = false }: { preview?: boolean } = {}) {
        this.setWebshop(preview ? forceWebshopOpenForPreview(webshop) : webshop);
        this.$context = $context;
        this.platform = platform;
        this.preview = preview;

        this.applyTheme();
        setFavicon(this.organization, this.webshop);
    }

    private setWebshop(webshop: Webshop) {
        this.originalWebshop = webshop;
        this.webshop = webshop.withUnlocked(this.discountCodes);
    }

    /**
     * Whether codes can change which products are visible: also when all hidden products are unlocked now
     */
    get hasHiddenProducts() {
        return this.originalWebshop.products.some(p => p.hidden);
    }

    /**
     * Shows the hidden products and seats that these codes unlock
     */
    setDiscountCodes(discountCodes: DiscountCode[]) {
        this.discountCodes = discountCodes;
        this.webshop = toRaw(this.originalWebshop).withUnlocked(discountCodes);
    }

    /**
     * Preview: the webshop with the settings in the dashboard that are not saved yet
     */
    setPreviewWebshop(webshop: Webshop) {
        this.setWebshop(forceWebshopOpenForPreview(webshop));
        this.applyTheme();
    }

    private applyTheme() {
        if (this.webshop.meta.color) {
            ColorHelper.setColor(this.webshop.meta.color);
        } else if (this.$context.organization?.meta.color) {
            ColorHelper.setColor(this.$context.organization?.meta.color);
        } else {
            if (this.platform.config.color) {
                ColorHelper.setColor(this.platform.config.color);
            }
        }
        ColorHelper.setDarkMode(this.webshop.meta.darkMode ?? DarkMode.Off);
    }

    /**
     * Doing authenticated requests
     */
    get optionalAuthenticatedServer() {
        return this.$context.optionalAuthenticatedServer;
    }

    /**
     * Doing authenticated requests
     */
    get server() {
        const server = NetworkManager.server;
        server.host = 'https://' + this.organization.id + '.' + STAMHOOFD.domains.api;
        return server;
    }

    get unscopedServer() {
        return NetworkManager.server;
    }

    async reload() {
        // The preview shows the webshop of the dashboard, with the settings that are not saved yet
        if (this.preview) {
            return;
        }
        const response = await this.optionalAuthenticatedServer.request({
            method: 'GET',
            path: '/webshop/' + this.webshop.id,
            decoder: Webshop as Decoder<Webshop>,
        });
        // The webshop comes without it (see CheckoutManager.updateCustomer)
        response.data.orderedAmounts = toRaw(this.originalWebshop).orderedAmounts;
        this.setWebshop(response.data);
    }

    /**
     * What the signed in customer already ordered, which counts towards the order limits
     */
    setOrderedAmounts(orderedAmounts: OrderedAmount[]) {
        // Never changed in place: the product lists only recalculate when the webshop is replaced
        // The copy would contain reactive products otherwise, which makes long lists slow
        const webshop = toRaw(this.originalWebshop).patch({});
        webshop.orderedAmounts = orderedAmounts;
        this.setWebshop(webshop);
    }
}
