import { ObjectData } from '@stamhoofd/common-encoding';
import { describe, expect, it, afterEach } from 'vitest';
import { Language } from '@stamhoofd/types/Language';

import { CustomerFieldRequirement } from './CustomerFieldRequirement.js';
import { CustomerSettings } from './CustomerSettings.js';
import { RichText } from '../RichText.js';
import { TranslatedRichText, TranslatedRichTextPatch } from '../TranslatedRichText.js';
import { Version } from '../Version.js';
import { CheckoutMethodPrice, WebshopMetaData, WebshopOrderMode } from './WebshopMetaData.js';

const { Required, Optional, Disabled } = CustomerFieldRequirement;

/**
 * 418 predates both migrations tested here: customerSettings replaces the phoneEnabled / birthDayEnabled / addressEnabled /
 * genderEnabled flags in 419, orderMode replaces cartEnabled in NextVersion.
 */
const oldVersion = 418;
const newVersion = 419;

function encode(meta: WebshopMetaData, version: number) {
    return meta.encode({ version }) as Record<string, any>;
}

function decode(data: Record<string, any>, version: number) {
    return WebshopMetaData.decode(new ObjectData(data, { version }));
}

function encodePatch(patch: ReturnType<typeof WebshopMetaData.patch>, version: number) {
    return patch.encode({ version }) as Record<string, any>;
}

function decodePatch(data: Record<string, any>, version: number) {
    return WebshopMetaData.patchType().decode(new ObjectData(data, { version }));
}

describe('WebshopMetaData.customerSettings 418 <-> 419', () => {
    it('does not ask the phone number in a new webshop', () => {
        const meta = WebshopMetaData.create({});

        expect(meta.customerSettings.phone).toBe(Disabled);
        expect(meta.customerSettings.name).toBe(Required);
        expect(meta.customerSettings.email).toBe(Required);
    });

    it('keeps asking the phone number in older data without settings', () => {
        const meta = decode({}, 423);

        expect(meta.customerSettings.phone).toBe(Required);
        expect(meta.customerSettings.name).toBe(Required);
        expect(meta.customerSettings.email).toBe(Required);
    });

    it('does not ask the phone number in 424 data without settings', () => {
        const meta = decode({}, 424);

        expect(meta.customerSettings.phone).toBe(Disabled);
    });

    describe('upgrade: 418 -> 419', () => {
        it('builds the settings from the flags', () => {
            const meta = decode(
                {
                    phoneEnabled: false,
                    birthDayEnabled: true,
                    addressEnabled: false,
                    genderEnabled: true,
                },
                oldVersion,
            );

            expect(meta.customerSettings.phone).toBe(Disabled);
            expect(meta.customerSettings.birthDay).toBe(Required);
            expect(meta.customerSettings.address).toBe(Disabled);
            expect(meta.customerSettings.gender).toBe(Required);
            // Always asked from the person placing the order
            expect(meta.customerSettings.name).toBe(Required);
            expect(meta.customerSettings.email).toBe(Required);
        });

        it('uses the flag defaults when they are missing', () => {
            const meta = decode({}, oldVersion);

            expect(meta.customerSettings.phone).toBe(Required);
            expect(meta.customerSettings.birthDay).toBe(Disabled);
            expect(meta.customerSettings.address).toBe(Disabled);
            expect(meta.customerSettings.gender).toBe(Disabled);
        });

        it('does not run on data that already has the settings', () => {
            const meta = decode(
                {
                    phoneEnabled: true,
                    customerSettings: {
                        email: Required,
                        phone: Disabled,
                        birthDay: Optional,
                        gender: Disabled,
                        address: Disabled,
                    },
                },
                newVersion,
            );

            expect(meta.customerSettings.phone).toBe(Disabled);
            expect(meta.customerSettings.birthDay).toBe(Optional);
        });
    });

    describe('downgrade: 419 -> 418', () => {
        it('derives the flags from the settings and drops the settings', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({
                    phone: Disabled,
                    birthDay: Optional,
                    address: Required,
                    gender: Disabled,
                }),
                // Stale values: an older client must not see these
                legacyPhoneEnabled: true,
                legacyBirthDayEnabled: false,
                legacyAddressEnabled: false,
                legacyGenderEnabled: true,
            });

            const encoded = encode(meta, oldVersion);

            expect(encoded.phoneEnabled).toBe(false);
            // Optional is still asked, so the flag stays on
            expect(encoded.birthDayEnabled).toBe(true);
            expect(encoded.addressEnabled).toBe(true);
            expect(encoded.genderEnabled).toBe(false);
            expect(encoded.customerSettings).toBeUndefined();
        });

        it('keeps the settings on 419', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({ phone: Optional, birthDay: Disabled }),
            });

            const encoded = encode(meta, newVersion);

            expect(encoded.customerSettings).toMatchObject({ phone: Optional, birthDay: Disabled });
        });

        it('survives a round trip through a 418 client', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({
                    phone: Required,
                    birthDay: Disabled,
                    address: Required,
                    gender: Disabled,
                }),
            });

            const roundTripped = decode(encode(meta, oldVersion), oldVersion);

            expect(roundTripped.customerSettings.phone).toBe(Required);
            expect(roundTripped.customerSettings.birthDay).toBe(Disabled);
            expect(roundTripped.customerSettings.address).toBe(Required);
            expect(roundTripped.customerSettings.gender).toBe(Disabled);
        });

        it('keeps an Optional field intact on a 419 round trip', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({ phone: Optional, birthDay: Disabled }),
            });

            const roundTripped = decode(encode(meta, newVersion), newVersion);

            expect(roundTripped.customerSettings.phone).toBe(Optional);
            expect(roundTripped.customerSettings.birthDay).toBe(Disabled);
        });
    });

    describe('upgradePatch: 418 -> 419', () => {
        it('turns a flag patch into a settings patch', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({
                    phone: Required,
                    birthDay: Required,
                    address: Disabled,
                    gender: Disabled,
                }),
            });

            const patched = meta.patch(
                decodePatch({ phoneEnabled: false, addressEnabled: true }, oldVersion),
            );

            expect(patched.customerSettings.phone).toBe(Disabled);
            expect(patched.customerSettings.address).toBe(Required);
            // Not part of the patch
            expect(patched.customerSettings.birthDay).toBe(Required);
            expect(patched.customerSettings.gender).toBe(Disabled);
        });

        it('leaves the settings alone for a patch without flags', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({ phone: Optional, birthDay: Required }),
            });

            const patched = meta.patch(decodePatch({ name: 'Nieuwe naam' }, oldVersion));

            expect(patched.name).toBe('Nieuwe naam');
            expect(patched.customerSettings.phone).toBe(Optional);
            expect(patched.customerSettings.birthDay).toBe(Required);
        });
    });

    describe('downgradePatch: 419 -> 418', () => {
        it('encodes a settings patch as flags', () => {
            const patch = WebshopMetaData.patch({
                customerSettings: CustomerSettings.patch({ phone: Disabled, gender: Optional }),
            });

            const encoded = encodePatch(patch, oldVersion);

            expect(encoded.phoneEnabled).toBe(false);
            expect(encoded.genderEnabled).toBe(true);
            // Not part of the patch
            expect(encoded.birthDayEnabled).toBeUndefined();
            expect(encoded.addressEnabled).toBeUndefined();
            expect(encoded.customerSettings).toBeUndefined();
        });

        it('keeps the settings patch on 419', () => {
            const patch = WebshopMetaData.patch({
                customerSettings: CustomerSettings.patch({ phone: Disabled }),
            });

            const encoded = encodePatch(patch, newVersion);

            expect(encoded.customerSettings).toMatchObject({ phone: Disabled });
            expect(encoded.phoneEnabled).toBeUndefined();
        });

        it('encodes nothing for a patch that does not touch the settings', () => {
            const encoded = encodePatch(WebshopMetaData.patch({ name: 'Nieuwe naam' }), oldVersion);

            expect(encoded.name).toBe('Nieuwe naam');
            expect(encoded.phoneEnabled).toBeUndefined();
            expect(encoded.birthDayEnabled).toBeUndefined();
            expect(encoded.addressEnabled).toBeUndefined();
            expect(encoded.genderEnabled).toBeUndefined();
        });

        it('survives a patch round trip through a 418 client', () => {
            const meta = WebshopMetaData.create({
                customerSettings: CustomerSettings.create({ phone: Required, birthDay: Required }),
            });
            const patch = WebshopMetaData.patch({
                customerSettings: CustomerSettings.patch({ phone: Disabled }),
            });

            const patched = meta.patch(decodePatch(encodePatch(patch, oldVersion), oldVersion));

            expect(patched.customerSettings.phone).toBe(Disabled);
            expect(patched.customerSettings.birthDay).toBe(Required);
        });
    });
});

/**
 * orderMode replaces the cartEnabled flag: true = Cart, false = Single. Bulk is new and unknown to older clients.
 */
describe('WebshopMetaData.orderMode <-> cartEnabled', () => {
    it('upgrades the cartEnabled flag of an older client', () => {
        expect(decode({ cartEnabled: true }, oldVersion).orderMode).toBe(WebshopOrderMode.Cart);
        expect(decode({ cartEnabled: false }, oldVersion).orderMode).toBe(WebshopOrderMode.Single);
        // Before 180 there was no flag: every webshop had a cart
        expect(decode({}, 179).orderMode).toBe(WebshopOrderMode.Cart);
    });

    it('ignores a stale cartEnabled flag on data that already has the order mode', () => {
        expect(
            decode({ orderMode: WebshopOrderMode.Bulk, cartEnabled: false }, Version).orderMode,
        ).toBe(WebshopOrderMode.Bulk);
    });

    it('downgrades the order mode to the cartEnabled flag for an older client', () => {
        expect(
            encode(WebshopMetaData.create({ orderMode: WebshopOrderMode.Cart }), oldVersion),
        ).toMatchObject({ cartEnabled: true });
        expect(
            encode(WebshopMetaData.create({ orderMode: WebshopOrderMode.Bulk }), oldVersion),
        ).toMatchObject({ cartEnabled: true });
        expect(
            encode(WebshopMetaData.create({ orderMode: WebshopOrderMode.Single }), oldVersion),
        ).toMatchObject({ cartEnabled: false });
        expect(
            encode(WebshopMetaData.create({ orderMode: WebshopOrderMode.Bulk }), oldVersion)
                .orderMode,
        ).toBeUndefined();
    });

    it('upgrades a cartEnabled patch of an older client', () => {
        const meta = WebshopMetaData.create({ orderMode: WebshopOrderMode.Bulk });

        expect(meta.patch(decodePatch({ cartEnabled: false }, oldVersion)).orderMode).toBe(
            WebshopOrderMode.Single,
        );
        expect(meta.patch(decodePatch({ cartEnabled: true }, oldVersion)).orderMode).toBe(
            WebshopOrderMode.Cart,
        );
        expect(meta.patch(decodePatch({ name: 'Nieuwe naam' }, oldVersion)).orderMode).toBe(
            WebshopOrderMode.Bulk,
        );
    });

    it('downgrades an order mode patch for an older client', () => {
        expect(
            encodePatch(WebshopMetaData.patch({ orderMode: WebshopOrderMode.Single }), oldVersion),
        ).toMatchObject({ cartEnabled: false });
        expect(
            encodePatch(WebshopMetaData.patch({ orderMode: WebshopOrderMode.Bulk }), oldVersion),
        ).toMatchObject({ cartEnabled: true });
        expect(
            encodePatch(WebshopMetaData.patch({ name: 'Nieuwe naam' }), oldVersion).cartEnabled,
        ).toBeUndefined();
    });
});

describe('CheckoutMethodPrice.hasReducedPrice', () => {
    it('is true when the price drops from the minimum order amount', () => {
        expect(
            CheckoutMethodPrice.create({ price: 5_0000, minimumPrice: 50_0000, discountPrice: 0 })
                .hasReducedPrice,
        ).toBe(true);
    });

    it('is false when the price rises from the minimum order amount', () => {
        expect(
            CheckoutMethodPrice.create({
                price: 5_0000,
                minimumPrice: 50_0000,
                discountPrice: 10_0000,
            }).hasReducedPrice,
        ).toBe(false);
    });

    it('is false when the price stays the same', () => {
        expect(
            CheckoutMethodPrice.create({
                price: 5_0000,
                minimumPrice: 50_0000,
                discountPrice: 5_0000,
            }).hasReducedPrice,
        ).toBe(false);
    });

    it('is false without a minimum order amount', () => {
        expect(
            CheckoutMethodPrice.create({ price: 5_0000, minimumPrice: null, discountPrice: 0 })
                .hasReducedPrice,
        ).toBe(false);
    });
});

/**
 * The description became translatable with NextVersion, so Version - 1 behaves as an older client.
 */
describe('WebshopMetaData description versioning', () => {
    const dutch = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' });
    const french = RichText.create({ html: '<p>Bonjour</p>', text: 'Bonjour' });
    const originalGetLanguage = (globalThis as any).$getLanguage;

    afterEach(() => {
        (globalThis as any).$getLanguage = originalGetLanguage;
    });

    it('upgrades a RichText description from an older version', () => {
        const encoded = encode(WebshopMetaData.create({}), Version - 1);
        encoded.description = dutch.encode({ version: Version - 1 });

        const decoded = new ObjectData(encoded, { version: Version - 1 }).decode(WebshopMetaData);
        expect(decoded.description).toBeInstanceOf(TranslatedRichText);
        expect(decoded.description.isDefault).toBe(true);
        expect(decoded.description.html).toBe('<p>Hallo</p>');
    });

    it('still upgrades a plain string description from before version 181', () => {
        const decoded = new ObjectData({ description: 'Hallo' }, { version: 180 }).decode(
            WebshopMetaData,
        );
        expect(decoded.description).toBeInstanceOf(TranslatedRichText);
        expect(decoded.description.text).toBe('Hallo');
    });

    it('downgrades a translated description to a RichText in the request language for older clients', () => {
        const meta = WebshopMetaData.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        (globalThis as any).$getLanguage = () => Language.French;
        const encoded = encode(meta, Version - 1);
        expect(
            new ObjectData(encoded.description, { version: Version - 1 }).decode(RichText).text,
        ).toBe('Bonjour');
    });

    it('keeps all translations when encoding and decoding the latest version', () => {
        const meta = WebshopMetaData.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        const decoded = new ObjectData(encode(meta, Version), { version: Version }).decode(
            WebshopMetaData,
        );
        expect(decoded.description.get(Language.Dutch).text).toBe('Hallo');
        expect(decoded.description.get(Language.French).text).toBe('Bonjour');
    });

    it('only changes the Dutch description for a patch from an older client', () => {
        const meta = WebshopMetaData.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        const encoded = WebshopMetaData.patch({}).encode({ version: Version - 1 }) as Record<
            string,
            any
        >;
        encoded.description = RichText.create({ html: '<p>Dag</p>', text: 'Dag' }).encode({
            version: Version - 1,
        });

        const decoded = new ObjectData(encoded, { version: Version - 1 }).decode(
            WebshopMetaData.patchType(),
        );
        const patched = meta.patch(decoded);
        expect(patched.description.get(Language.Dutch).text).toBe('Dag');
        expect(patched.description.get(Language.French).text).toBe('Bonjour');
    });

    it('encodes and decodes a language patch', () => {
        const meta = WebshopMetaData.create({
            description: TranslatedRichText.create({ [Language.Dutch]: dutch }),
        });
        const patch = WebshopMetaData.patch({
            description: new TranslatedRichTextPatch({ [Language.French]: french }),
        });

        const decoded = new ObjectData(patch.encode({ version: Version }), {
            version: Version,
        }).decode(WebshopMetaData.patchType());
        const patched = meta.patch(decoded);
        expect(patched.description.languages).toEqual([Language.Dutch, Language.French]);
    });
});
