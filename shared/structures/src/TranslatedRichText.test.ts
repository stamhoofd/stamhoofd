import { AutoEncoder, field, ObjectData } from '@stamhoofd/common-encoding';
import { Language } from '@stamhoofd/types/Language';

import { RichText } from './RichText.js';
import {
    TranslatedRichText,
    TranslatedRichTextDecoder,
    TranslatedRichTextPatch,
} from './TranslatedRichText.js';
import { TranslatedString } from './TranslatedString.js';

const dutch = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' });
const french = RichText.create({ html: '<p>Bonjour</p>', text: 'Bonjour' });
const english = RichText.create({ html: '<p>Hello</p>', text: 'Hello' });

describe('TranslatedRichText', () => {
    it('encodes an untranslated value as a plain RichText', () => {
        const value = TranslatedRichText.create(dutch);
        const encoded = value.encode({ version: 426 });
        expect(encoded).toEqual(dutch.encode({ version: 426 }));

        const decoded = new ObjectData(encoded, { version: 426 }).decode(TranslatedRichTextDecoder);
        expect(decoded.isDefault).toBe(true);
        expect(decoded.html).toBe('<p>Hallo</p>');
    });

    it('keeps the language of a value with a single translation', () => {
        const value = TranslatedRichText.create({ [Language.French]: french });
        const decoded = new ObjectData(value.encode({ version: 426 }), { version: 426 }).decode(
            TranslatedRichTextDecoder,
        );
        expect(decoded.isDefault).toBe(false);
        expect(decoded.languages).toEqual([Language.French]);

        // A later language patch keeps the existing translation
        const patched = decoded.patch(new TranslatedRichTextPatch({ [Language.Dutch]: dutch }));
        expect(patched.get(Language.French).text).toBe('Bonjour');
        expect(patched.get(Language.Dutch).text).toBe('Hallo');
    });

    it('ignores languages with an undefined value', () => {
        const value = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: undefined,
        });
        expect(value.languages).toEqual([Language.Dutch]);
        expect(value.clone().languages).toEqual([Language.Dutch]);
        expect(value.transformForDiff().get(Language.Dutch)).toBe('Hallo');
        expect(Object.keys(value.encode({ version: 426 }) as object)).toEqual([Language.Dutch]);
    });

    it('encodes and decodes multiple languages', () => {
        const value = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: french,
        });
        const encoded = value.encode({ version: 426 });

        const decoded = new ObjectData(encoded, { version: 426 }).decode(TranslatedRichTextDecoder);
        expect(decoded.isDefault).toBe(false);
        expect(decoded.languages).toEqual([Language.Dutch, Language.French]);
        expect(decoded.get(Language.Dutch).html).toBe('<p>Hallo</p>');
        expect(decoded.get(Language.French).html).toBe('<p>Bonjour</p>');
    });

    it('rejects unknown language keys', () => {
        expect(() =>
            new ObjectData({ xx: dutch.encode({ version: 426 }) }, { version: 426 }).decode(
                TranslatedRichTextDecoder,
            ),
        ).toThrow();
    });

    it('falls back to another language when the requested one is missing', () => {
        const value = TranslatedRichText.create({ [Language.Dutch]: dutch });
        expect(value.getIfExists(Language.French)).toBeNull();
        expect(value.get(Language.French).text).toBe('Hallo');
    });

    it('patches a single language and removes languages with null', () => {
        const value = TranslatedRichText.create({ [Language.Dutch]: dutch });

        const added = value.patch(new TranslatedRichTextPatch({ [Language.French]: french }));
        expect(added.languages).toEqual([Language.Dutch, Language.French]);

        const removed = added.patch(new TranslatedRichTextPatch({ [Language.Dutch]: null }));
        expect(removed.languages).toEqual([Language.French]);

        // Original is not modified
        expect(value.languages).toEqual([Language.Dutch]);
    });

    it('merges patches of different languages', () => {
        const merged = new TranslatedRichTextPatch({ [Language.Dutch]: dutch }).patch(
            new TranslatedRichTextPatch({ [Language.French]: null }),
        );

        const value = TranslatedRichText.create({
            [Language.French]: french,
            [Language.English]: english,
        });
        const patched = value.patch(merged);
        expect(patched.languages.sort()).toEqual([Language.English, Language.Dutch].sort());
        expect(patched.get(Language.Dutch).text).toBe('Hallo');
    });

    it('creates a patch that only contains the changed languages', () => {
        const from = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: french,
        });
        const to = TranslatedRichText.create({
            [Language.Dutch]: RichText.create({ html: '<p>Dag</p>', text: 'Dag' }),
            [Language.English]: english,
        });

        const patch = TranslatedRichText.createPatch(from, to);
        expect(patch).toBeInstanceOf(TranslatedRichTextPatch);
        expect(patch.changes).toEqual({
            [Language.Dutch]: to.get(Language.Dutch),
            [Language.English]: english,
            [Language.French]: null,
        });

        // Unchanged languages edited concurrently by someone else are kept
        const concurrent = from.patch(
            new TranslatedRichTextPatch({
                [Language.French]: RichText.create({ html: '<p>Salut</p>', text: 'Salut' }),
            }),
        );
        expect(
            concurrent
                .patch(
                    TranslatedRichText.createPatch(
                        from,
                        from.patch(new TranslatedRichTextPatch({ [Language.Dutch]: english })),
                    ),
                )
                .get(Language.French).text,
        ).toBe('Salut');
    });

    it('creates a full replacement when switching between untranslated and translated content', () => {
        const untranslated = TranslatedRichText.create(dutch);
        const translated = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: french,
        });

        for (const [from, to] of [
            [untranslated, translated],
            [translated, untranslated],
        ]) {
            const patched = from.patch(TranslatedRichText.createPatch(from, to));
            expect(patched.encode({ version: 426 })).toEqual(to.encode({ version: 426 }));
        }
    });

    it('replaces the value when patched with a RichText', () => {
        const value = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: french,
        });
        const patched = value.patch(
            new TranslatedRichTextPatch(
                TranslatedRichText.create(RichText.create({ html: '<p>Nieuw</p>', text: 'Nieuw' })),
            ),
        );
        expect(patched.isDefault).toBe(true);
        expect(patched.text).toBe('Nieuw');
    });

    it('becomes untranslated when the last language is removed', () => {
        const value = TranslatedRichText.create({
            [Language.Dutch]: dutch,
            [Language.French]: french,
        });

        // Two users each remove a different language
        const patched = value.patch(
            new TranslatedRichTextPatch({ [Language.Dutch]: null, [Language.French]: null }),
        );
        expect(patched.isDefault).toBe(true);
        expect(patched.text).toBe('');

        // Removing a language from an untranslated value changes nothing
        const untranslated = TranslatedRichText.create(dutch);
        expect(untranslated.patch(new TranslatedRichTextPatch({ [Language.French]: null }))).toBe(
            untranslated,
        );
    });

    it('is empty when a reader in the current language sees no text', () => {
        expect(TranslatedRichText.create().isEmpty).toBe(true);
        expect(
            TranslatedRichText.create(RichText.create({ html: '<p></p><p></p>', text: '\n' }))
                .isEmpty,
        ).toBe(true);
        // A missing language falls back to another one
        expect(TranslatedRichText.create({ [Language.French]: french }).isEmpty).toBe(false);
    });

    it('decodes an empty language map as an untranslated value', () => {
        const decoded = new ObjectData({}, { version: 426 }).decode(TranslatedRichTextDecoder);
        expect(decoded.isDefault).toBe(true);
        expect(decoded.text).toBe('');
    });
});

class TestStruct extends AutoEncoder {
    @field({ decoder: RichText })
    @field(TranslatedRichText.field({ version: 426 }))
    description = TranslatedRichText.create();
}

describe('TranslatedRichText in merged patches', () => {
    const both = TranslatedRichText.create({ [Language.Dutch]: dutch, [Language.French]: french });
    const onlyFrench = TranslatedRichText.create({ [Language.French]: french });
    const addEnglish = new TranslatedRichTextPatch({ [Language.English]: english });
    const patchWith = (description: TranslatedRichTextPatch) => TestStruct.patch({ description });

    /** Merges the patches the way a view does, and sends the result to the backend */
    const apply = (...patches: TranslatedRichTextPatch[]) => {
        const merged = patches.map(patchWith).reduce((a, b) => a.patch(b));
        expect(merged.description).toBeInstanceOf(TranslatedRichTextPatch);
        const decoded = new ObjectData(merged.encode({ version: 426 }), { version: 426 }).decode(
            TestStruct.patchType(),
        );
        return TestStruct.create({ description: both }).patch(decoded).description;
    };

    it('drops the earlier language changes in a replacement', () => {
        const untranslated = apply(
            addEnglish,
            new TranslatedRichTextPatch(TranslatedRichText.create(dutch)),
        );
        expect(untranslated.isDefault).toBe(true);
        expect(untranslated.text).toBe('Hallo');

        expect(apply(addEnglish, new TranslatedRichTextPatch(onlyFrench)).languages).toEqual([
            Language.French,
        ]);
    });

    it('applies later language changes to a replacement', () => {
        expect(apply(new TranslatedRichTextPatch(onlyFrench), addEnglish).languages.sort()).toEqual(
            [Language.English, Language.French],
        );

        // 'No translation' and then a language: the languages from before do not come back
        expect(
            apply(
                new TranslatedRichTextPatch(TranslatedRichText.create(dutch)),
                new TranslatedRichTextPatch({ [Language.Dutch]: dutch }),
            ).languages,
        ).toEqual([Language.Dutch]);
    });

    it('gives the same result merged and one by one', () => {
        const cases: [TranslatedRichText, TranslatedRichTextPatch, TranslatedRichTextPatch][] = [
            [
                TranslatedRichText.create(dutch),
                TranslatedRichText.createPatch(TranslatedRichText.create(dutch), onlyFrench),
                new TranslatedRichTextPatch({ [Language.French]: null }),
            ],
            [
                both,
                new TranslatedRichTextPatch({
                    [Language.Dutch]: null,
                    [Language.English]: english,
                }),
                new TranslatedRichTextPatch({ [Language.Dutch]: english }),
            ],
            // Undefined is no change
            [
                both,
                new TranslatedRichTextPatch({ [Language.Dutch]: english }),
                new TranslatedRichTextPatch({ [Language.Dutch]: undefined }),
            ],
        ];
        for (const [value, first, second] of cases) {
            const encode = (v: TranslatedRichText) => v.encode({ version: 426 });
            expect(encode(value.patch(first.patch(second)))).toEqual(
                encode(value.patch(first).patch(second)),
            );
        }
    });

    it('replaces the whole value when a patch contains a full value', () => {
        const replace = TestStruct.patch({ description: onlyFrench });
        const value = TestStruct.create({ description: both });
        expect(value.patch(replace).description.languages).toEqual([Language.French]);

        const merged = patchWith(addEnglish).patch(replace);
        expect(merged.description).toBeInstanceOf(TranslatedRichTextPatch);
        expect(value.patch(merged).description.languages).toEqual([Language.French]);
    });

    it('decodes a full value in a patch as a replacement', () => {
        const encoded = TestStruct.patch({}).encode({ version: 426 }) as Record<string, unknown>;
        encoded.description = onlyFrench.encode({ version: 426 });
        const decoded = new ObjectData(encoded, { version: 426 }).decode(TestStruct.patchType());
        const patched = TestStruct.create({ description: both }).patch(decoded);
        expect(patched.description.languages).toEqual([Language.French]);
    });

    it('refuses a change of only a part of a language', () => {
        const encoded = TestStruct.patch({}).encode({ version: 426 }) as Record<string, unknown>;
        encoded.description = {
            _isPatch: true,
            [Language.Dutch]: RichText.patch({ html: '<p>Dag</p>' }).encode({ version: 426 }),
        };
        expect(() =>
            new ObjectData(encoded, { version: 426 }).decode(TestStruct.patchType()),
        ).toThrow('send the full rich text');
    });
});

class LaterFieldStruct extends AutoEncoder {
    @field({ decoder: RichText, version: 300 })
    @field(TranslatedRichText.field({ version: 426 }))
    description = TranslatedRichText.create();
}

describe('TranslatedRichText.field', () => {
    it('upgrades a RichText from an older version', () => {
        const encoded = TestStruct.create({}).encode({ version: 425 }) as Record<string, unknown>;
        encoded.description = dutch.encode({ version: 425 });

        const decoded = new ObjectData(encoded, { version: 425 }).decode(TestStruct);
        expect(decoded.description).toBeInstanceOf(TranslatedRichText);
        expect(decoded.description.isDefault).toBe(true);
        expect(decoded.description.html).toBe('<p>Hallo</p>');
    });

    it.each([
        ['an old version', 425],
        ['a version before the RichText field existed', 299],
    ])('stays decodable when the field is missing in data of %s', (_, version) => {
        const decoded = new ObjectData({}, { version }).decode(LaterFieldStruct);
        expect(decoded.description.translations).toBeInstanceOf(RichText);

        const stored = new ObjectData(decoded.encode({ version: 426 }), { version: 426 });
        expect(stored.decode(LaterFieldStruct).description.text).toBe('');
    });

    it('downgrades to a RichText for older clients', () => {
        const struct = TestStruct.create({
            description: TranslatedRichText.create({
                [Language.French]: french,
                [Language.English]: english,
            }),
        });
        const encoded = struct.encode({ version: 425 }) as Record<string, unknown>;
        expect(new ObjectData(encoded.description, { version: 425 }).decode(RichText).text).toBe(
            'Hello',
        );
    });

    describe('changes from an older client', () => {
        const change = (description: unknown) => {
            const encoded = TestStruct.patch({}).encode({ version: 425 }) as Record<
                string,
                unknown
            >;
            encoded.description = description;
            return new ObjectData(encoded, { version: 425 }).decode(TestStruct.patchType());
        };

        it.each([
            ['an untranslated value', TranslatedRichText.create(dutch)],
            [
                'a translated value',
                TranslatedRichText.create({ [Language.Dutch]: dutch, [Language.French]: french }),
            ],
        ])('replaces %s, without assuming a language', (_, description) => {
            const patched = TestStruct.create({ description }).patch(
                change(english.encode({ version: 425 })),
            );
            expect(patched.description.isDefault).toBe(true);
            expect(patched.description.html).toBe('<p>Hello</p>');
        });

        it('refuses a change of only a part of the rich text', () => {
            const html = RichText.patch({ html: '<p>Dag</p>' }).encode({ version: 425 });
            expect(() => change(html)).toThrow('send the full rich text');
        });
    });

    it('downgrades a patch for older clients', () => {
        const languagePatch = TestStruct.patch({
            description: new TranslatedRichTextPatch({
                [Language.Dutch]: dutch,
                [Language.French]: french,
            }),
        });
        const encoded = languagePatch.encode({ version: 425 }) as Record<string, unknown>;
        expect(new ObjectData(encoded.description, { version: 425 }).decode(RichText).text).toBe(
            'Hallo',
        );

        const fullPatch = TestStruct.patch({
            description: new TranslatedRichTextPatch(TranslatedRichText.create(french)),
        });
        const encodedFull = fullPatch.encode({ version: 425 }) as Record<string, unknown>;
        expect(
            new ObjectData(encodedFull.description, { version: 425 }).decode(RichText).text,
        ).toBe('Bonjour');
    });

    it('downgrades a full value in a patch', () => {
        const patch = TestStruct.patch({
            description: TranslatedRichText.create({ [Language.French]: french }),
        });
        const encoded = patch.encode({ version: 425 }) as Record<string, unknown>;
        expect(new ObjectData(encoded.description, { version: 425 }).decode(RichText).text).toBe(
            'Bonjour',
        );
    });

    it('downgrades a replacement to the text its readers see', () => {
        const patch = TestStruct.patch({
            description: TranslatedRichText.createPatch(
                TranslatedRichText.create(dutch),
                TranslatedRichText.create({ [Language.French]: french }),
            ),
        });
        const encoded = patch.encode({ version: 425 }) as Record<string, unknown>;
        expect(new ObjectData(encoded.description, { version: 425 }).decode(RichText).text).toBe(
            'Bonjour',
        );
    });

    it.each([
        ['removes the language', { [Language.Dutch]: null }],
        ['only changes another language', { [Language.English]: english }],
    ])('does not send an old client a patch that %s', (_, changes) => {
        const patch = TestStruct.patch({ description: new TranslatedRichTextPatch(changes) });
        const encoded = patch.encode({ version: 425 }) as Record<string, unknown>;
        expect(encoded.description).toBeUndefined();
    });
});

describe('TranslatedRichText.fromTranslatedString', () => {
    it('keeps a language empty that is not written yet', () => {
        const text = TranslatedRichText.fromTranslatedString(
            new TranslatedString({ nl: 'Hallo', fr: '' }),
        );
        expect(text.getIfExists(Language.French)?.text).toBe('');
        expect(text.get(Language.French).text).toBe('Hallo');
    });

    it('keeps an untranslated string untranslated', () => {
        const converted = TranslatedRichText.fromTranslatedString(
            new TranslatedString('Hallo\nWereld'),
        );
        expect(converted.isDefault).toBe(true);
        expect(converted.html).toBe('<p>Hallo</p><p>Wereld</p>');
    });

    it('converts every language', () => {
        const converted = TranslatedRichText.fromTranslatedString(
            new TranslatedString({ [Language.Dutch]: 'Hallo', [Language.French]: 'Bonjour' }),
        );
        expect(converted.languages.sort()).toEqual([Language.Dutch, Language.French].sort());
        expect(converted.get(Language.Dutch).html).toBe('<p>Hallo</p>');
        expect(converted.get(Language.French).text).toBe('Bonjour');
    });
});

describe('TranslatedRichText with an empty language', () => {
    const french = RichText.create({ html: '<p>Bonjour</p>', text: 'Bonjour' });
    const cleared = RichText.create({ html: '<p></p>', text: '' });

    it('shows readers of an empty language another language', () => {
        const value = TranslatedRichText.create({
            [Language.Dutch]: cleared,
            [Language.French]: french,
        });
        expect(value.get(Language.Dutch)).toEqual(french);
        expect(value.get(Language.English)).toEqual(french);
        expect(value.getIfExists(Language.Dutch)).toEqual(cleared);
        expect(value.languages).toEqual([Language.Dutch, Language.French]);
    });

    it('stays empty when every language is empty', () => {
        const value = TranslatedRichText.create({ [Language.Dutch]: cleared });
        expect(value.get(Language.Dutch)).toEqual(cleared);
        expect(value.get(Language.French).isEmpty).toBe(true);
    });
});

describe('TranslatedRichText.deepSet', () => {
    const languages = { [Language.Dutch]: dutch, [Language.French]: french };

    it.each([
        {
            name: 'an untranslated value to a translated one',
            from: () => TranslatedRichText.create(english.clone()),
            to: () => TranslatedRichText.create(languages).clone(),
        },
        {
            name: 'a translated value to an untranslated one',
            from: () => TranslatedRichText.create(languages).clone(),
            to: () => TranslatedRichText.create(english.clone()),
        },
        {
            name: 'a translated value to one with other languages',
            from: () => TranslatedRichText.create(languages).clone(),
            to: () => TranslatedRichText.create({ [Language.French]: english.clone() }),
        },
    ])('changes $name when the answer of a save is stored', ({ from, to }) => {
        const struct = TestStruct.create({ description: from() });
        const expected = to().encode({ version: 426 });
        struct.deepSet(TestStruct.create({ description: to() }));

        expect(struct.description.isDefault).toBe(to().isDefault);
        expect(struct.description.languages).toEqual(to().languages);
        expect(struct.description.encode({ version: 426 })).toEqual(expected);
    });
});
