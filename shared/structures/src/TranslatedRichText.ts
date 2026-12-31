import type {
    AutoEncoderPatchType,
    Data,
    Decoder,
    Encodeable,
    EncodeContext,
    Patchable,
    PlainObject,
} from '@stamhoofd/common-encoding';
import { EnumDecoder, ObjectData } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Language } from '@stamhoofd/types/Language';
import { RichText } from './RichText.js';
import { TranslatedString } from './TranslatedString.js';

type RichTextLanguageMap = {
    [key in Language]?: RichText;
};

type RichTextLanguageMapPatch = {
    [key in Language]?: RichText | null;
};

/**
 * The html and text belong together, and without the other half there is no complete text to store
 */
function throwPartialChange(field?: string): never {
    throw new SimpleError({
        code: 'invalid_field',
        message:
            'Changing only a part of a rich text is not supported in this version, send the full rich text',
        field,
    });
}

/**
 * Changes individual languages of a TranslatedRichText, so concurrent edits of different languages
 * don't overwrite each other, or replaces the whole value.
 */
export class TranslatedRichTextPatch implements Encodeable, Patchable<TranslatedRichTextPatch> {
    /**
     * A TranslatedRichText replaces the whole value.
     * In a language map, null removes the translation (if it exists).
     */
    changes: RichTextLanguageMapPatch | TranslatedRichText;

    constructor(changes: RichTextLanguageMapPatch | TranslatedRichText) {
        this.changes = changes;
    }

    patch(patch: TranslatedRichTextPatch | TranslatedRichText): this {
        if (patch instanceof TranslatedRichText) {
            return new TranslatedRichTextPatch(patch) as this;
        }
        if (patch.changes instanceof TranslatedRichText) {
            return patch as this;
        }
        if (this.changes instanceof TranslatedRichText) {
            return new TranslatedRichTextPatch(this.changes.patch(patch)) as this;
        }

        const changes = { ...this.changes };
        for (const language of Object.keys(patch.changes) as Language[]) {
            if (patch.changes[language] !== undefined) {
                changes[language] = patch.changes[language];
            }
        }
        return new TranslatedRichTextPatch(changes) as this;
    }

    encode(context: EncodeContext) {
        if (this.changes instanceof TranslatedRichText) {
            return this.changes.encode(context);
        }
        const encoded: { [key: string]: PlainObject } = {};
        for (const key of Object.keys(this.changes) as Language[]) {
            const value = this.changes[key];
            if (value !== undefined) {
                encoded[key] = value === null ? null : value.encode(context);
            }
        }
        return { ...encoded, _isPatch: true };
    }
}

/**
 * RichText counterpart of TranslatedString. Stores a plain RichText when it is not known
 * in which language it was written, so existing RichText values can be upgraded without a migration.
 */
export class TranslatedRichText implements Encodeable, Patchable<TranslatedRichTextPatch> {
    translations: RichTextLanguageMap | RichText;

    constructor(translations: RichTextLanguageMap | RichText = RichText.create({})) {
        this.translations = translations;
    }

    static create(translations: RichTextLanguageMap | RichText = RichText.create({})) {
        return new TranslatedRichText(translations);
    }

    /**
     * Converts every language of a translated string into a rich text, keeping an untranslated value untranslated
     */
    static fromTranslatedString(value: TranslatedString): TranslatedRichText {
        if (value.isDefault || value.languages.length === 0) {
            return TranslatedRichText.create(RichText.fromText(value.toString()));
        }

        const translations: RichTextLanguageMap = {};
        for (const language of value.languages) {
            translations[language] = RichText.fromText(value.getIfExists(language) ?? '');
        }
        return TranslatedRichText.create(translations);
    }

    get isDefault(): boolean {
        return this.translations instanceof RichText;
    }

    get languages(): Language[] {
        if (this.translations instanceof RichText) {
            return [];
        }
        const translations = this.translations;
        return (Object.keys(translations) as Language[]).filter(
            (language) => translations[language] !== undefined,
        );
    }

    getIfExists(language: Language): RichText | null {
        if (this.translations instanceof RichText) {
            return this.translations;
        }
        return this.translations[language] ?? null;
    }

    /**
     * The text to show to a reader: a language that was added but not written yet falls back to another one
     */
    get(language: Language): RichText {
        if (this.translations instanceof RichText) {
            return this.translations;
        }

        let empty: RichText | null = null;
        for (const candidate of [language, Language.English, Language.Dutch, ...this.languages]) {
            const value = this.translations[candidate];
            if (value === undefined) {
                continue;
            }
            if (!value.isEmpty) {
                return value;
            }
            empty ??= value;
        }
        return empty ?? RichText.create({});
    }

    toRichText(): RichText {
        return this.get($getLanguage());
    }

    get html(): string {
        return this.toRichText().html;
    }

    get text(): string {
        return this.toRichText().text;
    }

    /**
     * Whether a reader in the current language gets to see nothing
     */
    get isEmpty(): boolean {
        return this.toRichText().isEmpty;
    }

    toString() {
        return this.text;
    }

    /**
     * Audit logs show the text of every language, the same way as a TranslatedString
     */
    transformForDiff(): TranslatedString {
        if (this.translations instanceof RichText) {
            return new TranslatedString(this.translations.text);
        }
        const texts: { [key in Language]?: string } = {};
        for (const language of this.languages) {
            texts[language] = this.translations[language]!.text;
        }
        return new TranslatedString(texts);
    }

    /**
     * A full value, which every AutoEncoder patch can contain, replaces this value
     */
    patch(patch: TranslatedRichTextPatch | TranslatedRichText): this {
        const changes = patch instanceof TranslatedRichText ? patch : patch.changes;
        if (changes instanceof TranslatedRichText) {
            return changes as this;
        }

        if (this.translations instanceof RichText && Object.keys(changes).length === 0) {
            return this;
        }

        const translations: RichTextLanguageMap =
            this.translations instanceof RichText ? {} : { ...this.translations };
        for (const key of Object.keys(changes) as Language[]) {
            const value = changes[key];
            if (value === null) {
                delete translations[key];
            } else if (value !== undefined) {
                translations[key] = value;
            }
        }

        if (Object.keys(translations).length === 0) {
            // Removing the last language (e.g. two users each removing a different one) leaves nothing to translate
            return this.translations instanceof RichText
                ? this
                : (new TranslatedRichText() as this);
        }
        return new TranslatedRichText(translations) as this;
    }

    /**
     * The patch that changes `from` into `to`, only containing the languages that were changed.
     */
    static createPatch(from: TranslatedRichText, to: TranslatedRichText): TranslatedRichTextPatch {
        if (from.translations instanceof RichText || to.translations instanceof RichText) {
            return new TranslatedRichTextPatch(to);
        }

        const changes: RichTextLanguageMapPatch = {};
        for (const language of to.languages) {
            const previous = from.getIfExists(language);
            const value = to.translations[language]!;
            if (!previous || previous.html !== value.html || previous.text !== value.text) {
                changes[language] = value;
            }
        }
        for (const language of from.languages) {
            if (!to.languages.includes(language)) {
                changes[language] = null;
            }
        }
        return new TranslatedRichTextPatch(changes);
    }

    clone(): TranslatedRichText {
        if (this.translations instanceof RichText) {
            return new TranslatedRichText(this.translations.clone());
        }
        const translations: RichTextLanguageMap = {};
        for (const language of this.languages) {
            translations[language] = this.translations[language]!.clone();
        }
        return new TranslatedRichText(translations);
    }

    /**
     * An untranslated value is encoded as a plain RichText, a translated value as an object keyed by language.
     * Unlike TranslatedString, a single language is not collapsed to a plain RichText: that would turn it
     * into an untranslated value after a round trip, and a later language patch would then discard it.
     */
    encode(context: EncodeContext) {
        if (this.translations instanceof RichText) {
            return this.translations.encode(context);
        }
        const encoded: { [key: string]: PlainObject } = {};
        for (const key of this.languages) {
            encoded[key] = this.translations[key]!.encode(context);
        }
        return encoded;
    }

    /**
     * Use to change an existing RichText field into a TranslatedRichText field
     */
    static field(options: { version: number }) {
        return {
            ...options,
            decoder: TranslatedRichTextDecoder,
            upgrade: (old: RichText | TranslatedRichText): TranslatedRichText => {
                if (old instanceof TranslatedRichText) {
                    // The field was missing in the old data, so it already has the default value of the class
                    return old;
                }
                return new TranslatedRichText(old);
            },
            downgrade: (value: TranslatedRichText): RichText => value.toRichText(),
            upgradePatch: (
                old: RichText | AutoEncoderPatchType<RichText> | undefined,
            ): TranslatedRichTextPatch | undefined => {
                if (old === undefined) {
                    return undefined;
                }
                if (!(old instanceof RichText)) {
                    throwPartialChange();
                }
                return new TranslatedRichTextPatch(new TranslatedRichText(old));
            },
            /**
             * An old client shows one language, so it only gets a change of that language.
             * It keeps the previous text when only other languages change.
             */
            downgradePatch: (
                value: TranslatedRichTextPatch | TranslatedRichText | undefined,
            ): RichText | undefined => {
                if (value === undefined) {
                    return undefined;
                }
                const changes = value instanceof TranslatedRichText ? value : value.changes;
                if (changes instanceof TranslatedRichText) {
                    return changes.toRichText();
                }
                return changes[$getLanguage()] ?? undefined;
            },
        };
    }
}

export class TranslatedRichTextPatchDecoderStatic implements Decoder<TranslatedRichTextPatch> {
    decode(data: Data): TranslatedRichTextPatch {
        if (typeof data.value !== 'object' || data.value === null) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Expected an object',
                field: data.currentField,
            });
        }

        const translations: RichTextLanguageMapPatch = {};
        for (const key of Object.keys(data.value as object)) {
            if (key === '_isPatch') {
                continue;
            }
            const language = new EnumDecoder(Language).decode(
                new ObjectData(key, data.context, data.addToCurrentField(key)),
            );
            const field = data.field(key);
            if (field.value !== null && field.optionalField('_isPatch')?.boolean) {
                throwPartialChange(field.currentField);
            }
            translations[language] = field.nullable(RichText as Decoder<RichText>);
        }
        return new TranslatedRichTextPatch(translations);
    }

    patchType() {
        return TranslatedRichTextPatchDecoder;
    }

    patchIdentifier(): Decoder<string | number> {
        throw new Error('A patched translated rich text can not be used inside a PatchableArray');
    }
}

export const TranslatedRichTextPatchDecoder = new TranslatedRichTextPatchDecoderStatic();

export class TranslatedRichTextDecoderStatic implements Decoder<TranslatedRichText> {
    decode(data: Data): TranslatedRichText {
        if (typeof data.value !== 'object' || data.value === null) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Expected an object',
                field: data.currentField,
            });
        }

        if ('html' in data.value || 'text' in data.value) {
            return new TranslatedRichText(data.decode(RichText as Decoder<RichText>));
        }

        const translations: RichTextLanguageMap = {};
        for (const key of Object.keys(data.value as object)) {
            const language = new EnumDecoder(Language).decode(
                new ObjectData(key, data.context, data.addToCurrentField(key)),
            );
            translations[language] = data.field(key).decode(RichText as Decoder<RichText>);
        }
        if (Object.keys(translations).length === 0) {
            // The default values of a RichText can be left out, so this is an empty text
            return new TranslatedRichText();
        }
        return new TranslatedRichText(translations);
    }

    getDefaultValue() {
        return new TranslatedRichText();
    }

    patchType() {
        return TranslatedRichTextPatchDecoder;
    }

    patchIdentifier(): Decoder<string | number> {
        throw new Error('A translated rich text can not be used inside a PatchableArray');
    }
}

export const TranslatedRichTextDecoder = new TranslatedRichTextDecoderStatic();
