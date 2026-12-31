import { ObjectData } from '@stamhoofd/common-encoding';
import { describe, expect, it } from 'vitest';

import { RichText } from '../RichText.js';
import { TranslatedRichText } from '../TranslatedRichText.js';
import { Product } from './Product.js';

function encode(product: Product | ReturnType<typeof Product.patch>, version: number) {
    return product.encode({ version }) as Record<string, unknown>;
}

function decode(data: Record<string, unknown>, version: number) {
    return Product.decode(
        new ObjectData({ ...encode(Product.create({}), version), ...data }, { version }),
    );
}

function decodePatch(data: Record<string, unknown>, version: number) {
    return Product.patchType().decode(new ObjectData(data, { version }));
}

/**
 * 424 makes allowMultiple nullable: null follows the order mode of the webshop (see Webshop.allowsMultiple)
 */
describe('Product.allowMultiple 423 <-> 424', () => {
    const before = 423;
    const after = 424;

    it('keeps the value of an older client as a setting of its own', () => {
        expect(decode({ allowMultiple: true }, before).allowMultiple).toBe(true);
        expect(decode({ allowMultiple: false }, before).allowMultiple).toBe(false);
    });

    it('keeps the old default for older data without a value', () => {
        const data = encode(Product.create({}), before);
        delete data.allowMultiple;

        expect(Product.decode(new ObjectData(data, { version: before })).allowMultiple).toBe(true);
    });

    it('uses null as default for new products', () => {
        expect(Product.create({}).allowMultiple).toBeNull();

        const data = encode(Product.create({}), after);
        delete data.allowMultiple;
        expect(Product.decode(new ObjectData(data, { version: after })).allowMultiple).toBeNull();
    });

    it('keeps null on 424', () => {
        expect(decode({ allowMultiple: null }, after).allowMultiple).toBeNull();
    });

    it('sends null as the old default to an older client', () => {
        expect(encode(Product.create({ allowMultiple: null }), before).allowMultiple).toBe(true);
        expect(encode(Product.create({ allowMultiple: false }), before).allowMultiple).toBe(false);
    });

    it('upgrades and downgrades patches', () => {
        const product = Product.create({ allowMultiple: null });
        expect(
            product.patch(decodePatch({ id: product.id, allowMultiple: false }, before))
                .allowMultiple,
        ).toBe(false);
        expect(
            product.patch(decodePatch({ id: product.id, name: 'Nieuwe naam' }, before))
                .allowMultiple,
        ).toBeNull();

        expect(
            encode(Product.patch({ id: product.id, allowMultiple: null }), before).allowMultiple,
        ).toBe(true);
        expect(
            encode(Product.patch({ id: product.id, name: 'Nieuwe naam' }), before).allowMultiple,
        ).toBeUndefined();
    });
});

/**
 * 431 makes description a RichText instead of a string
 */
describe('Product.description 430 <-> 431', () => {
    const before = 430;
    const after = 431;
    const html = '<p>Met <strong>saus</strong></p>';
    const rich = Product.create({
        description: TranslatedRichText.create(RichText.create({ html, text: 'Met saus' })),
    });

    it('keeps the text of older data', () => {
        expect(decode({ description: 'Met saus' }, before).description).toEqual(
            TranslatedRichText.create(RichText.create({ html: '', text: 'Met saus' })),
        );
    });

    it('is empty for older data without a description', () => {
        const data = encode(Product.create({}), before);
        delete data.description;
        const product = Product.decode(new ObjectData(data, { version: before }));
        expect(product.description).toEqual(TranslatedRichText.create());
    });

    it('keeps the html on 431', () => {
        expect(Product.decode(new ObjectData(encode(rich, after), { version: after }))).toEqual(
            rich,
        );
    });

    it('sends the text to an older client', () => {
        expect(encode(rich, before).description).toBe('Met saus');
    });

    it('replaces the html when an older client changes the text', () => {
        const patch = decodePatch({ id: rich.id, description: 'Zonder saus' }, before);
        expect(rich.patch(patch).description).toEqual(
            TranslatedRichText.create(RichText.create({ html: '', text: 'Zonder saus' })),
        );
    });

    it('keeps the html when an older client changes something else', () => {
        const patch = decodePatch({ id: rich.id, name: 'Spaghetti' }, before);
        expect(rich.patch(patch).description.html).toBe(html);
    });

    it('downgrades patches', () => {
        const patch = Product.patch({ id: rich.id, description: rich.description });
        expect(encode(patch, before).description).toBe('Met saus');
        expect(encode(Product.patch({ id: rich.id }), before).description).toBeUndefined();
    });

    it('is empty after the editor is cleared', () => {
        expect(RichText.create({ html: '<p></p><p></p>', text: '\n\n' }).isEmpty).toBe(true);
        expect(rich.description.isEmpty).toBe(false);
    });
});
