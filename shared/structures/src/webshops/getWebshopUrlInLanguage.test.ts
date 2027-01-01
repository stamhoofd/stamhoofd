import { Language } from '@stamhoofd/types/Language';
import { expect, it, vi } from 'vitest';

import { getWebshopUrlInLanguage } from './getWebshopUrlInLanguage.js';
import { WebshopPreview } from './Webshop.js';
import { WebshopMetaData } from './WebshopMetaData.js';
import { Multilingual } from './Multilingual.js';

const organization = { address: { country: 'BE' } };

it('has the language right after the domain when the webshop is multilingual', ({
    onTestFinished,
}) => {
    vi.stubGlobal('STAMHOOFD', {
        ...STAMHOOFD,
        domains: { webshop: { '': 'shop.example.com' } },
    });
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const getUrl = (properties: Partial<WebshopPreview>, isMultilingual: boolean) =>
        getWebshopUrlInLanguage(
            WebshopPreview.create({
                uri: 'kamp',
                ...properties,
                meta: WebshopMetaData.create({
                    defaultLanguage: isMultilingual ? Multilingual : null,
                    domainActive: true,
                }),
            }),
            organization,
            Language.French,
        );

    expect(getUrl({}, false)).toBe('shop.example.com/kamp');
    expect(getUrl({}, true)).toBe('shop.example.com/fr/kamp');
    expect(getUrl({ domain: 'tickets.example.com' }, true)).toBe('tickets.example.com/fr');
    expect(getUrl({ domain: 'tickets.example.com', domainUri: 'bal' }, true)).toBe(
        'tickets.example.com/fr/bal',
    );
});
