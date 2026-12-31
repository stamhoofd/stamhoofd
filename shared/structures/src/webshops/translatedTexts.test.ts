import type { AutoEncoder } from '@stamhoofd/common-encoding';
import { ObjectData } from '@stamhoofd/common-encoding';
import { Language } from '@stamhoofd/types/Language';
import { describe, expect, it } from 'vitest';

import { PaymentMethodSettings } from '../PaymentConfiguration.js';
import { Policy } from '../Policy.js';
import { TransferSettings } from './TransferSettings.js';
import { TranslatedString } from '../TranslatedString.js';
import { Version } from '../Version.js';
import { Category } from './Category.js';
import { ProductDiscountSettings } from './Discount.js';
import { Option, OptionMenu, Product, ProductLocation, ProductPrice } from './Product.js';
import { WebshopField } from './WebshopField.js';
import { WebshopMetaData, WebshopDeliveryMethod } from './WebshopMetaData.js';

const versionBeforeTranslations = 434;

/**
 * The fields of a webshop that were a string until version 434, and can have a translation since then.
 */
const fields: { type: typeof AutoEncoder; names: string[] }[] = [
    { type: Category, names: ['name', 'description'] },
    { type: Option, names: ['name'] },
    { type: OptionMenu, names: ['name'] },
    { type: Policy, names: ['name'] },
    { type: Product, names: ['name'] },
    { type: ProductLocation, names: ['name'] },
    { type: ProductPrice, names: ['name'] },
    { type: WebshopField, names: ['name', 'description', 'placeholder'] },
    { type: WebshopMetaData, names: ['name', 'title', 'orderTitle'] },
    { type: WebshopDeliveryMethod, names: ['name', 'description'] },
    { type: TransferSettings, names: ['infoDescription'] },
    { type: PaymentMethodSettings, names: ['warningText'] },
    { type: ProductDiscountSettings, names: ['cartLabel'] },
];

describe.each(fields.flatMap(({ type, names }) => names.map((name) => ({ type, name }))))(
    'Translations of $type.name $name',
    ({ type, name }) => {
        const encode = (text: TranslatedString, version: number) =>
            type.create({ [name]: text }).encode({ version }) as Record<string, unknown>;
        const decode = (data: Record<string, unknown>, version: number) =>
            (type.decode(new ObjectData(data, { version })) as Record<string, any>)[name];

        it('upgrades a text without a language', () => {
            const data = encode(TranslatedString.create('Eetfestijn'), versionBeforeTranslations);
            expect(data[name]).toBe('Eetfestijn');
            expect(decode(data, versionBeforeTranslations)).toEqual(
                TranslatedString.create('Eetfestijn'),
            );
        });

        it('keeps every translation', () => {
            const text = TranslatedString.create({
                [Language.Dutch]: 'Eetfestijn',
                [Language.French]: 'Souper',
            });
            expect(decode(encode(text, Version), Version)).toEqual(text);
        });
    },
);

describe('A patch for a client from before the translations', () => {
    const encode = (patch: ReturnType<typeof Category.patch>) =>
        patch.encode({ version: versionBeforeTranslations }) as Record<string, unknown>;

    it('has the text without a language', () => {
        const name = TranslatedString.create({ [Language.Dutch]: 'Dranken' });
        expect(encode(Category.patch({ name })).name).toBe('Dranken');
        expect(encode(Category.patch({ name: 'Dranken' })).name).toBe('Dranken');
    });

    it('leaves out a text that did not change', () => {
        expect(encode(Category.patch({ name: 'Dranken' })).description).toBeUndefined();
    });
});

describe('ProductDiscountSettings.cartLabel', () => {
    it('was null without a label before it could be translated', () => {
        const data = ProductDiscountSettings.create({}).encode({
            version: versionBeforeTranslations,
        }) as Record<string, unknown>;
        expect(data.cartLabel).toBeNull();
        expect(
            ProductDiscountSettings.decode(
                new ObjectData(data, { version: versionBeforeTranslations }),
            ).cartLabel,
        ).toEqual(TranslatedString.create());

        delete data.cartLabel;
        expect(
            ProductDiscountSettings.decode(
                new ObjectData(data, { version: versionBeforeTranslations }),
            ).cartLabel,
        ).toEqual(TranslatedString.create());
    });
});
