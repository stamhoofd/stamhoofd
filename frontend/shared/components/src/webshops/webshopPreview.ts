import type { Decoder } from '@stamhoofd/common-encoding';
import { ObjectData } from '@stamhoofd/common-encoding';
import { Version, Webshop, WebshopMetaData, WebshopStatus } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { Multilingual } from '@stamhoofd/structures/webshops/Multilingual.js';

/**
 * The dashboard shows the real webshop in an iframe as a preview, with the settings that are not saved yet.
 * The webshop (opened with this query parameter) tells the dashboard when it is loaded, after which the dashboard
 * sends the webshop again after every change.
 */
export const webshopPreviewParameter = 'stamhoofd-preview';

const readyType = 'stamhoofd-webshop-preview-ready';
const updateType = 'stamhoofd-webshop-preview-update';

/**
 * The webshop only loads its language when it opens, so the language is part of the url of the preview: the preview
 * opens again when the language changes. Empty for a webshop that uses the language of the organization.
 */
const languageParameter = 'stamhoofd-preview-language';
const multilingualValue = 'multilingual';

export function getWebshopPreviewUrl(webshopUrl: string, webshop: Webshop) {
    const search = new URLSearchParams({
        [webshopPreviewParameter]: '',
        [languageParameter]: webshop.meta.defaultLanguage === Multilingual ? multilingualValue : (webshop.meta.defaultLanguage ?? ''),
    });
    return 'https://' + webshopUrl + '?' + search.toString();
}

/**
 * The webshop with the language settings of the preview, which might not be saved yet
 */
export function withWebshopPreviewLanguage(webshop: Webshop, search: URLSearchParams): Webshop {
    const language = search.get(languageParameter);
    if (language === multilingualValue) {
        return webshop.patch({ meta: WebshopMetaData.patch({ defaultLanguage: Multilingual }) });
    }
    if (language === '') {
        return webshop.patch({ meta: WebshopMetaData.patch({ defaultLanguage: null }) });
    }
    if (Object.values(Language).includes(language as Language)) {
        return webshop.patch({ meta: WebshopMetaData.patch({ defaultLanguage: language as Language }) });
    }
    return webshop;
}

/**
 * Only the dashboard can send a webshop to a preview
 */
export function getWebshopPreviewDashboardOrigin() {
    return 'https://' + STAMHOOFD.domains.dashboard;
}

/**
 * The preview shows the webshop as if it is open: the administrator also wants to see a webshop that is closed (manually
 * or by its end date) or that only opens later. A closed webshop shows no products and cannot be followed through its
 * checkout.
 */
export function forceWebshopOpenForPreview(webshop: Webshop): Webshop {
    const open = webshop.clone();
    open.meta.status = WebshopStatus.Open;
    open.meta.openAt = null;
    // Only an end date that passed still closes it: one in the future keeps its warning that the webshop closes soon
    if (open.isClosed()) {
        open.meta.availableUntil = null;
    }
    return open;
}

export function createWebshopPreviewReadyMessage() {
    return { type: readyType };
}

export function isWebshopPreviewReadyMessage(data: unknown): boolean {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === readyType;
}

/**
 * Only the public part of the webshop: a PrivateWebshop would also send its private settings (e.g. the payment
 * settings) into the page of the webshop
 */
export function createWebshopPreviewUpdateMessage(webshop: Webshop) {
    const context = { version: Version };
    const publicWebshop = (Webshop as Decoder<Webshop>).decode(new ObjectData(webshop.encode(context), context));
    return { type: updateType, version: Version, webshop: publicWebshop.encode(context) };
}

export function decodeWebshopPreviewUpdateMessage(data: unknown): Webshop | null {
    if (typeof data !== 'object' || data === null) {
        return null;
    }
    const message = data as { type?: unknown; version?: unknown; webshop?: unknown };
    if (message.type !== updateType || typeof message.version !== 'number') {
        return null;
    }
    return (Webshop as Decoder<Webshop>).decode(new ObjectData(message.webshop, { version: message.version }));
}
