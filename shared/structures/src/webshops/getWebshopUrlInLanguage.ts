import type { Language } from '@stamhoofd/types/Language';

import { Multilingual } from './Multilingual.js';
import type { Webshop, WebshopPreview } from './Webshop.js';

/**
 * The url of a webshop for a customer whose language is known. A multilingual webshop opens in the language of the
 * browser without a language in its url. The language always comes right after the domain.
 */
export function getWebshopUrlInLanguage(
    webshop: Webshop | WebshopPreview,
    organization: { address: { country: string } },
    language: Language,
): string {
    const url = webshop.getUrl(organization);
    if (webshop.meta.defaultLanguage !== Multilingual) {
        return url;
    }
    const [domain, ...path] = url.split('/');
    return [domain, language, ...path].join('/');
}
