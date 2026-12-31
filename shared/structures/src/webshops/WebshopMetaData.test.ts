import { ObjectData } from '@stamhoofd/common-encoding';
import { describe, expect, it, afterEach } from 'vitest';
import { Language } from '@stamhoofd/types/Language';

import { CustomerFieldRequirement } from './CustomerFieldRequirement.js';
import { CustomerSettings } from './CustomerSettings.js';
import { RichText } from '../RichText.js';
import { TranslatedRichText, TranslatedRichTextPatch } from '../TranslatedRichText.js';
import { Version } from '../Version.js';
import {
    CheckoutMethodPrice,
    WebshopMetaData,
    WebshopOrderMode,
    WebshopTimeSlot,
} from './WebshopMetaData.js';
import { Multilingual } from './Multilingual.js';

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

describe('WebshopMetaData.getFixedLanguage', () => {
    it.each([
        [
            'the language of the organization',
            WebshopMetaData.create({}),
            Language.Dutch,
            Language.Dutch,
        ],
        [
            'its own language',
            WebshopMetaData.create({ defaultLanguage: Language.French }),
            Language.Dutch,
            Language.French,
        ],
        ['no language when the organization has none', WebshopMetaData.create({}), null, null],
        [
            'no language when it is multilingual',
            WebshopMetaData.create({ defaultLanguage: Multilingual }),
            Language.Dutch,
            null,
        ],
    ])('is %s', (_, meta, organizationLanguage, expected) => {
        expect(meta.getFixedLanguage(organizationLanguage)).toBe(expected);
        expect(meta.getMainLanguage(organizationLanguage)).toBe(expected ?? organizationLanguage);
    });
});

describe('WebshopMetaData.defaultLanguage', () => {
    it('stores a multilingual webshop as a symbol', () => {
        const data = encode(WebshopMetaData.create({ defaultLanguage: Multilingual }), Version);
        expect(data.defaultLanguage).toEqual({ $symbol: 'multilingual' });
        expect(decode(data, Version).defaultLanguage).toBe(Multilingual);
    });

    it('keeps the language of a webshop from before the symbol', () => {
        for (const defaultLanguage of [null, Language.French]) {
            const data = encode(WebshopMetaData.create({ defaultLanguage }), 434);
            expect(decode(data, 434).defaultLanguage).toBe(defaultLanguage);
        }
    });

    it('uses the language of the organization for older clients', () => {
        const multilingual = { defaultLanguage: Multilingual } as const;
        expect(encode(WebshopMetaData.create(multilingual), 434).defaultLanguage).toBe(null);
        expect(encodePatch(WebshopMetaData.patch(multilingual), 434).defaultLanguage).toBe(null);
    });
});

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

            expect(patched.name.toString()).toBe('Nieuwe naam');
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

describe('WebshopTimeSlot.needsTimeRange', () => {
    // 23:30 UTC is already the next day in Brussels
    const slot = (date: string, start: number, end: number) =>
        WebshopTimeSlot.create({ date: new Date(date), startTime: start * 60, endTime: end * 60 });
    const saturday = slot('2027-02-12T23:30:00Z', 10, 12);
    const sunday = slot('2027-02-14T11:00:00Z', 14, 16);

    it('is not needed if every day has one time range', () => {
        expect(WebshopTimeSlot.needsTimeRange([saturday, sunday])(saturday)).toBe(false);
        expect(WebshopTimeSlot.needsTimeRange([saturday, sunday])(sunday)).toBe(false);
    });

    it('is not needed if two methods use the same hours on the same day', () => {
        expect(
            WebshopTimeSlot.needsTimeRange([saturday, slot('2027-02-13T11:00:00Z', 10, 12)])(
                saturday,
            ),
        ).toBe(false);
    });

    it('is needed for all days once one day has different hours', () => {
        const timeSlots = [saturday, slot('2027-02-13T11:00:00Z', 14, 16), sunday];
        expect(WebshopTimeSlot.needsTimeRange(timeSlots)(saturday)).toBe(true);
        expect(WebshopTimeSlot.needsTimeRange(timeSlots)(sunday)).toBe(true);
    });

    it('is needed if the hours or the day are not configured', () => {
        expect(
            WebshopTimeSlot.needsTimeRange([saturday, sunday])(
                slot('2027-02-14T11:00:00Z', 14, 17),
            ),
        ).toBe(true);
        expect(
            WebshopTimeSlot.needsTimeRange([saturday, sunday])(
                slot('2027-02-15T11:00:00Z', 14, 16),
            ),
        ).toBe(true);
        expect(WebshopTimeSlot.needsTimeRange([])(saturday)).toBe(true);
    });
});

/** The last version in which the rich text had no languages. Fixed, because Version increases with every release. */
const versionBeforeTranslations = 434;

describe('WebshopMetaData description versioning', () => {
    const dutch = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' });
    const french = RichText.create({ html: '<p>Bonjour</p>', text: 'Bonjour' });
    const originalGetLanguage = (globalThis as any).$getLanguage;

    afterEach(() => {
        (globalThis as any).$getLanguage = originalGetLanguage;
    });

    it('upgrades a RichText description from an older version', () => {
        const encoded = encode(WebshopMetaData.create({}), versionBeforeTranslations);
        encoded.description = dutch.encode({ version: versionBeforeTranslations });

        const decoded = new ObjectData(encoded, { version: versionBeforeTranslations }).decode(
            WebshopMetaData,
        );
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
        const encoded = encode(meta, versionBeforeTranslations);
        expect(
            new ObjectData(encoded.description, { version: versionBeforeTranslations }).decode(
                RichText,
            ).text,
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

    it('replaces the description with one without a language for an older client', () => {
        const meta = WebshopMetaData.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        const encoded = WebshopMetaData.patch({}).encode({
            version: versionBeforeTranslations,
        }) as Record<string, any>;
        encoded.description = RichText.create({ html: '<p>Dag</p>', text: 'Dag' }).encode({
            version: versionBeforeTranslations,
        });

        const decoded = new ObjectData(encoded, { version: versionBeforeTranslations }).decode(
            WebshopMetaData.patchType(),
        );
        const patched = meta.patch(decoded);
        expect(patched.description.isDefault).toBe(true);
        expect(patched.description.text).toBe('Dag');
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

describe('WebshopMetaData.description before 181, when it was a string', () => {
    it('stays decodable when the description is missing', () => {
        const meta = decode({}, 180);
        expect(meta.description.isEmpty).toBe(true);
        expect(decode(encode(meta, Version), Version).description.text).toBe('');
    });

    it('replaces the description with the string of a patch', () => {
        const meta = WebshopMetaData.create({
            description: TranslatedRichText.create({
                [Language.French]: RichText.create({ html: '<p>Bonjour</p>', text: 'Bonjour' }),
            }),
        });
        const patched = meta.patch(decodePatch({ description: 'Hallo' }, 180));
        expect(patched.description.isDefault).toBe(true);
        expect(patched.description.text).toBe('Hallo');
    });

    it('does not change the description in a patch without one', () => {
        expect(decodePatch({ name: 'Promo' }, 180).description).toBeUndefined();
        const encoded = encodePatch(WebshopMetaData.patch({ name: 'Promo' }), 180);
        expect(encoded.description).toBeUndefined();
    });
});
