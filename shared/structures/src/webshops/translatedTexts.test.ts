import type { AutoEncoder } from '@stamhoofd/common-encoding';
import { ObjectData } from '@stamhoofd/common-encoding';
import { Language } from '@stamhoofd/types/Language';
import { describe, expect, it } from 'vitest';

import { PaymentMethodSettings } from '../PaymentConfiguration.js';
import { Policy } from '../Policy.js';
import {
    SeatingMasterplanElement,
    SeatingPlan,
    SeatingPlanCategory,
    SeatingPlanSection,
} from '../SeatingPlan.js';
import { TransferSettings } from './TransferSettings.js';
import { RichText } from '../RichText.js';
import { TranslatedRichText } from '../TranslatedRichText.js';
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
    { type: SeatingPlan, names: ['wheelchairPolicy', 'limitedMobilityPolicy'] },
    { type: SeatingPlanCategory, names: ['name'] },
    { type: SeatingPlanSection, names: ['name'] },
    { type: SeatingMasterplanElement, names: ['label'] },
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

        it('is one text for an older client', () => {
            const text = TranslatedString.create({
                [Language.Dutch]: 'Eetfestijn',
                [Language.French]: 'Souper',
            });
            expect(encode(text, versionBeforeTranslations)[name]).toBe('Eetfestijn');
        });

        it('saves a patch of an older client', () => {
            const text = TranslatedString.create({
                [Language.Dutch]: 'Eetfestijn',
                [Language.French]: 'Souper',
            });
            const patch = (data: Record<string, unknown>) =>
                (
                    type
                        .create({ [name]: text })
                        .patch(
                            type
                                .patchType()
                                .decode(
                                    new ObjectData(
                                        { _isPatch: true, id: 'id', ...data },
                                        { version: versionBeforeTranslations },
                                    ),
                                ) as any,
                        ) as Record<string, any>
                )[name];

            expect(patch({ [name]: 'Kaasplank' })).toEqual(
                TranslatedString.create({
                    [Language.Dutch]: 'Kaasplank',
                    [Language.French]: 'Souper',
                }),
            );
            expect(patch({ [name]: '' })).toEqual(TranslatedString.create());
            expect(patch({})).toEqual(text);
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

describe('A translation that is removed', () => {
    it('is also removed after sending the patch', () => {
        const all = {
            [Language.Dutch]: 'Soep',
            [Language.French]: 'Soupe',
            [Language.English]: 'Soup',
        };
        const { [Language.English]: _, ...withoutEnglish } = all;
        const category = Category.create({ name: TranslatedString.create(all) });
        const data = Category.patch({
            id: category.id,
            name: TranslatedString.create(withoutEnglish),
        }).encode({ version: Version });
        const patch = Category.patchType().decode(new ObjectData(data, { version: Version }));

        expect(category.patch(patch).name).toEqual(TranslatedString.create(withoutEnglish));
    });
});

describe('Product.description', () => {
    it('upgrades a text without a language', () => {
        const data = Product.create({
            description: TranslatedRichText.create(
                RichText.create({ text: 'Kaas', html: '<p>Kaas</p>' }),
            ),
        }).encode({ version: versionBeforeTranslations });
        const product = Product.decode(
            new ObjectData(data, { version: versionBeforeTranslations }),
        );
        expect(product.description.toRichText().html).toBe('<p>Kaas</p>');
    });
});

describe('ProductDiscountSettings.cartLabel', () => {
    it('can be cleared by an older client', () => {
        const settings = ProductDiscountSettings.create({
            cartLabel: TranslatedString.create('Actie'),
        });
        const patch = ProductDiscountSettings.patchType().decode(
            new ObjectData(
                { _isPatch: true, id: settings.id, cartLabel: null },
                { version: versionBeforeTranslations },
            ),
        );
        expect(settings.patch(patch).cartLabel).toEqual(TranslatedString.create());
    });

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
