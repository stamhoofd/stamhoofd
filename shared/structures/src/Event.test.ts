import { ObjectData } from '@stamhoofd/common-encoding';
import { Language } from '@stamhoofd/types/Language';

import { Event, EventMeta } from './Event.js';
import { RichText } from './RichText.js';
import { TranslatedRichText, TranslatedRichTextPatch } from './TranslatedRichText.js';
import { TranslatedString, TranslatedStringPatch } from './TranslatedString.js';
import { Version } from './Version.js';

const dutch = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' });
const french = RichText.create({ html: '<p>Bonjour</p>', text: 'Bonjour' });
const english = RichText.create({ html: '<p>Hello</p>', text: 'Hello' });

/** The last version in which the name and the description had no languages. Fixed, because Version increases with every release. */
const versionBeforeTranslations = 434;

describe('EventMeta description versioning', () => {
    const originalGetLanguage = (globalThis as any).$getLanguage;

    afterEach(() => {
        (globalThis as any).$getLanguage = originalGetLanguage;
    });

    function setLanguage(language: Language) {
        (globalThis as any).$getLanguage = () => language;
    }

    it('upgrades a RichText description from an older version', () => {
        const encoded = EventMeta.create({}).encode({
            version: versionBeforeTranslations,
        }) as Record<string, unknown>;
        encoded.description = dutch.encode({ version: versionBeforeTranslations });

        const decoded = new ObjectData(encoded, { version: versionBeforeTranslations }).decode(
            EventMeta,
        );
        expect(decoded.description).toBeInstanceOf(TranslatedRichText);
        expect(decoded.description.isDefault).toBe(true);
        expect(decoded.description.html).toBe('<p>Hallo</p>');
    });

    it('downgrades a translated description to a RichText in the request language for older clients', () => {
        const meta = EventMeta.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        setLanguage(Language.French);
        const encoded = meta.encode({ version: versionBeforeTranslations }) as Record<
            string,
            unknown
        >;
        const description = new ObjectData(encoded.description, {
            version: versionBeforeTranslations,
        }).decode(RichText);
        expect(description.text).toBe('Bonjour');
    });

    it('keeps all translations when encoding and decoding the latest version', () => {
        const meta = EventMeta.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        const decoded = new ObjectData(meta.encode({ version: Version }), {
            version: Version,
        }).decode(EventMeta);
        expect(decoded.description.get(Language.Dutch).text).toBe('Hallo');
        expect(decoded.description.get(Language.French).text).toBe('Bonjour');
    });

    it('upgrades a RichText patch from an older client', () => {
        const encoded = EventMeta.patch({}).encode({
            version: versionBeforeTranslations,
        }) as Record<string, unknown>;
        encoded.description = dutch.encode({ version: versionBeforeTranslations });

        const decoded = new ObjectData(encoded, { version: versionBeforeTranslations }).decode(
            EventMeta.patchType(),
        );
        const patched = EventMeta.create({}).patch(decoded);
        expect(patched.description).toBeInstanceOf(TranslatedRichText);
        expect(patched.description.html).toBe('<p>Hallo</p>');
    });

    it('replaces the description with one without a language for an older client', () => {
        const meta = EventMeta.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });

        const encoded = EventMeta.patch({}).encode({
            version: versionBeforeTranslations,
        }) as Record<string, unknown>;
        encoded.description = english.encode({ version: versionBeforeTranslations });

        const decoded = new ObjectData(encoded, { version: versionBeforeTranslations }).decode(
            EventMeta.patchType(),
        );
        const patched = meta.patch(decoded);
        expect(patched.description.isDefault).toBe(true);
        expect(patched.description.text).toBe('Hello');
    });

    it('encodes and decodes a language patch', () => {
        const meta = EventMeta.create({
            description: TranslatedRichText.create({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });
        const patch = EventMeta.patch({
            description: new TranslatedRichTextPatch({
                [Language.English]: english,
                [Language.French]: null,
            }),
        });

        const decoded = new ObjectData(patch.encode({ version: Version }), {
            version: Version,
        }).decode(EventMeta.patchType());
        expect(decoded.description).toBeInstanceOf(TranslatedRichTextPatch);

        const patched = meta.patch(decoded);
        expect(patched.description.languages.sort()).toEqual(
            [Language.Dutch, Language.English].sort(),
        );
    });

    it('downgrades a language patch to a RichText for older clients', () => {
        const patch = EventMeta.patch({
            description: new TranslatedRichTextPatch({ [Language.Dutch]: dutch }),
        });

        const encoded = patch.encode({ version: versionBeforeTranslations }) as Record<
            string,
            unknown
        >;
        expect(
            new ObjectData(encoded.description, { version: versionBeforeTranslations }).decode(
                RichText,
            ).text,
        ).toBe('Hallo');
    });

    it('applies a translated patch', () => {
        const description = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: french,
        });
        const patch = EventMeta.patch({ description });

        const decoded = new ObjectData(patch.encode({ version: Version }), {
            version: Version,
        }).decode(EventMeta.patchType());
        const patched = EventMeta.create({}).patch(decoded);
        expect(patched.description.languages).toEqual([Language.Dutch, Language.French]);
    });
});

describe('Event.name: string → TranslatedString', () => {
    const event = Event.create({
        id: 'event-1',
        typeId: 'type-1',
        name: new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' }),
        startDate: new Date(2026, 6, 1),
        endDate: new Date(2026, 6, 10),
    });

    it('downgrades a translated name to the string in the current language', () => {
        const encoded = event.encode({ version: versionBeforeTranslations }) as { name: unknown };
        expect(encoded.name).toBe(event.name.get($getLanguage()));
    });

    it('keeps every translation at the current version', () => {
        const encoded = event.encode({ version: Version }) as { name: unknown };
        expect(encoded.name).toEqual({ nl: 'Zomerkamp', en: 'Summer camp' });

        const decoded = new ObjectData(encoded, { version: Version }).decode(Event);
        expect(decoded.name).toEqual(event.name);
    });

    it('upgrades a plain string name from an old client to an untranslated TranslatedString', () => {
        const encoded = event.encode({ version: versionBeforeTranslations }) as { name: unknown };
        encoded.name = 'Kamp';

        const decoded = new ObjectData(encoded, { version: versionBeforeTranslations }).decode(
            Event,
        );
        expect(decoded.name).toEqual(TranslatedString.create('Kamp'));
        expect(decoded.name.isDefault).toBe(true);
        expect(decoded.getNameWithPeriod()).toBe('Kamp (2026)');
        expect(decoded.slug).toBe('2026/kamp/event-1');
    });

    it('upgrades a string name patch to a Dutch translation patch', () => {
        // What a client on the previous version sends when it changes the name
        const encodedPatch = { id: 'event-1', name: 'Kamp' };

        const decoded = new ObjectData(encodedPatch, { version: versionBeforeTranslations }).decode(
            Event.patchType(),
        );
        expect(decoded.name).toEqual(new TranslatedStringPatch({ [Language.Dutch]: 'Kamp' }));
        expect(event.patch(decoded).name).toEqual(
            new TranslatedString({ nl: 'Kamp', en: 'Summer camp' }),
        );
    });

    it('downgrades a translation patch to the string for the current language', () => {
        const patch = Event.patch({
            id: 'event-1',
            name: TranslatedString.patch({ nl: 'Kamp', en: 'Camp' }),
        });
        const encoded = patch.encode({ version: versionBeforeTranslations }) as { name: unknown };
        expect(encoded.name).toBe($getLanguage() === Language.English ? 'Camp' : 'Kamp');
    });
});
