import type {
    Data,
    Decoder,
    Encodeable,
    EncodeContext,
    Patchable,
    PatchType,
} from '@stamhoofd/common-encoding';
import { EnumDecoder, ObjectData, StringDecoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { StringLikeObject } from '@stamhoofd/utility/StringLikeObject.js';
import type { LanguageMap } from '@stamhoofd/types/LanguageMap';
import { Language } from '@stamhoofd/types/Language';

type LanguageMapPatch = {
    [key in Language]?: string | null;
};

export class TranslatedStringPatch implements Encodeable, Patchable<TranslatedStringPatch> {
    /**
     * Setting to null will remove the translation (if it exists).
     */
    translations: LanguageMapPatch | string;

    constructor(translations: LanguageMapPatch | string) {
        this.translations = translations;
    }

    patch(patch: TranslatedStringPatch): this {
        if (typeof patch.translations === 'string') {
            return patch as this;
        }

        if (typeof this.translations === 'string' && Object.keys(patch.translations).length === 0) {
            // Ignore
            return this;
        }

        const c =
            typeof this.translations === 'string'
                ? (new TranslatedStringPatch({}) as this)
                : (new TranslatedStringPatch({ ...this.translations }) as this);
        for (const key in patch.translations) {
            if (Object.prototype.hasOwnProperty.call(patch.translations, key)) {
                const value = patch.translations[key] as string | null;
                c.translations[key] = value;
            }
        }
        return c;
    }

    encode(context: EncodeContext) {
        if (typeof this.translations === 'string') {
            return this.translations;
        }
        return { ...this.translations, _isPatch: true };
    }
}

/**
 * Accepts legacy untranslated strings as well as language maps, so existing stored
 * text can be decoded without first migrating it to a translated representation.
 */
export class TranslatedString
    implements Encodeable, Patchable<TranslatedStringPatch>, StringLikeObject
{
    translations: LanguageMap | string; // set to a string if not known in which language it is

    constructor(translations: LanguageMap | string = '') {
        this.translations = translations;
    }

    static create(translations: LanguageMap | string = '') {
        return new TranslatedString(translations);
    }

    get isDefault(): boolean {
        return typeof this.translations === 'string';
    }

    fallback(str: string) {
        if (this.length === 0) {
            return str;
        }
        return this.toString();
    }

    get length(): number {
        return this.toString().length;
    }

    toString() {
        return this.get($getLanguage());
    }

    valueOf() {
        return this.toString();
    }

    trim() {
        return this.toString().trim();
    }

    toLowerCase() {
        return this.toString().toLowerCase();
    }

    toUpperCase() {
        return this.toString().toUpperCase();
    }

    toLocaleLowerCase() {
        return this.toString().toLocaleLowerCase();
    }

    toLocaleUpperCase() {
        return this.toString().toLocaleUpperCase();
    }

    substr(start: number, length?: number) {
        return this.toString().substr(start, length);
    }

    substring(start: number, end?: number) {
        return this.toString().substring(start, end);
    }

    normalize(form?: string) {
        return this.toString().normalize(form);
    }

    replace(searchValue: string | RegExp, replaceValue: string) {
        return this.toString().replace(searchValue, replaceValue);
    }

    charAt(index: number) {
        return this.toString().charAt(index);
    }

    slice(start: number, end?: number) {
        return this.toString().slice(start, end);
    }

    split(separator: string | RegExp, limit?: number): string[] {
        return this.toString().split(separator, limit);
    }

    startsWith(searchString: string, position?: number) {
        return this.toString().startsWith(searchString, position);
    }

    match(regexp: string | RegExp) {
        return this.toString().match(regexp);
    }

    patch(patch: string | LanguageMapPatch | TranslatedStringPatch | TranslatedString): this {
        if (typeof patch === 'string') {
            // Set to simple string without translations
            return TranslatedString.create(patch) as this;
        }

        if (patch instanceof TranslatedString) {
            return patch as this;
        }

        if (!(patch instanceof TranslatedStringPatch) && !(patch instanceof TranslatedString)) {
            return this.patch(TranslatedString.patch(patch));
        }

        if (typeof patch.translations === 'string') {
            // Set to simple string without translations
            return TranslatedString.create(patch.translations) as this;
        }

        if (typeof this.translations === 'string' && Object.keys(patch.translations).length === 0) {
            // Ignore
            return this;
        }

        const c =
            typeof this.translations === 'string'
                ? (new TranslatedString({}) as this)
                : (new TranslatedString({ ...this.translations }) as this);
        for (const key in patch.translations) {
            if (key in patch.translations) {
                const value = patch.translations[key] as string | null;
                if (value === null) {
                    delete c.translations[key];
                } else {
                    c.translations[key] = value;
                }
            }
        }

        return c;
    }

    static patch(patch: LanguageMapPatch | string): PatchType<TranslatedString> {
        if (typeof patch === 'string') {
            return new TranslatedStringPatch({ [$getLanguage()]: patch });
        }

        return new TranslatedStringPatch(patch);
    }

    /**
     * The text in every language, or only the text itself when it is not translated.
     */
    get values(): string[] {
        if (typeof this.translations === 'string') {
            return [this.translations];
        }
        return Object.values(this.translations) as string[];
    }

    /**
     * Whether there is no text in any language.
     */
    get isEmpty(): boolean {
        return !this.values.some((value) => value.trim().length > 0);
    }

    /**
     * Changes the text in every language.
     */
    map(callback: (text: string) => string): TranslatedString {
        if (typeof this.translations === 'string') {
            return new TranslatedString(callback(this.translations));
        }
        return new TranslatedString(
            Object.fromEntries(
                Object.entries(this.translations).map(([language, text]) => [
                    language,
                    callback(text),
                ]),
            ),
        );
    }

    /**
     * Whether both have the same text in the same languages.
     */
    isEqual(other: TranslatedString): boolean {
        if (typeof this.translations === 'string' || typeof other.translations === 'string') {
            return this.translations === other.translations;
        }
        const translations = other.translations;
        return (
            this.languages.length === other.languages.length &&
            this.languages.every(
                (language) => this.getIfExists(language) === translations[language],
            )
        );
    }

    /**
     * Whether every translation is at least the given amount of characters long. A language without a text is too short.
     */
    hasMinimumLength(minimumLength: number): boolean {
        const values = this.values;
        return values.length > 0 && values.every((value) => value.trim().length >= minimumLength);
    }

    /**
     * Without the languages that were added but not filled in.
     */
    withoutEmptyLanguages(): TranslatedString {
        if (typeof this.translations === 'string') {
            return this;
        }
        return new TranslatedString(
            Object.fromEntries(
                Object.entries(this.translations).filter(([, value]) => value.trim().length > 0),
            ),
        );
    }

    /**
     * Whether people who use the same language can see the same text for both.
     */
    isEqualInSomeLanguage(other: TranslatedString): boolean {
        const languages = new Set([...this.languages, ...other.languages]);
        if (languages.size === 0) {
            return this.toString() === other.toString();
        }
        return [...languages].some((language) => this.get(language) === other.get(language));
    }

    /**
     * Whether people see the same text for both, in every language.
     */
    isEqualInEveryLanguage(other: TranslatedString): boolean {
        const languages = [...this.languages, ...other.languages];
        if (languages.length === 0) {
            return this.toString() === other.toString();
        }
        return languages.every((language) => this.get(language) === other.get(language));
    }

    get languages(): Language[] {
        if (typeof this.translations === 'string') {
            return [];
        }
        return Object.keys(this.translations) as Language[];
    }

    getIfExists(language: Language): string | null {
        if (typeof this.translations === 'string') {
            return this.translations;
        }

        if (this.translations[language] !== undefined) {
            return this.translations[language] as string;
        }
        return null;
    }

    /**
     * The text to show to a reader: a language that was added but not written yet falls back to another one
     */
    get(language: Language): string {
        if (typeof this.translations === 'string') {
            return this.translations;
        }

        for (const candidate of [language, Language.English, Language.Dutch, ...this.languages]) {
            const value = this.translations[candidate];
            if (value) {
                return value;
            }
        }
        return '';
    }

    static field(options: {
        version?: number;
        nullable?: boolean;
        defaultValue?: () => TranslatedString;
        isDefaultValue?: (v: TranslatedString | undefined | null) => boolean;
    }) {
        return {
            ...options,
            decoder: TranslatedStringDecoder,
            upgrade: TranslatedString.upgrade,
            downgrade: TranslatedString.downgrade,
            upgradePatch: (str: PatchType<string> | null): PatchType<TranslatedString> => {
                if (str === '' || str === null) {
                    // Cleared: without a language, because another translation would be shown otherwise
                    return new TranslatedStringPatch('');
                }
                if (typeof str !== 'string') {
                    return new TranslatedStringPatch({});
                }
                return new TranslatedStringPatch({ [Language.Dutch]: str }); // Note: before the version we expect the string to be in Dutch
            },
            downgradePatch: (
                name: TranslatedStringPatch | string | undefined,
            ): PatchType<string> => {
                if (name === undefined || typeof name === 'string') {
                    return name;
                }
                if (typeof name.translations === 'string') {
                    return name.translations;
                }
                return (
                    name.translations[$getLanguage()] ??
                    name.translations[Language.English] ??
                    name.translations[Language.Dutch] ??
                    undefined
                );
            },
            defaultValue: options.defaultValue, // ?? (() => new TranslatedString()),
            isDefaultValue: options.isDefaultValue,
        };
    }

    static upgrade(data: any): TranslatedString {
        if (typeof data === 'string') {
            return new TranslatedString(data);
        }
        if (data instanceof TranslatedString) {
            return data;
        }
        console.warn('TranslatedString: Upgrading from unknown type', data);
        return new TranslatedString();
    }

    static downgrade(data: TranslatedString): string {
        return data.toString();
    }

    encode(context: EncodeContext) {
        const keys = Object.keys(this.translations);
        if (keys.length === 0) {
            return '';
        }
        if (keys.length === 1) {
            return this.translations[keys[0]];
        }
        // A copy, because a reactive object can't be stored in IndexedDB
        return typeof this.translations === 'string' ? this.translations : { ...this.translations };
    }

    clone(): TranslatedString {
        if (typeof this.translations === 'string') {
            return new TranslatedString(this.translations);
        }
        return new TranslatedString({ ...this.translations });
    }

    _append(str: string | TranslatedString): this {
        if (typeof str === 'string') {
            return this.append(new TranslatedString(str));
        }
        const duplicate = this.clone();
        if (typeof duplicate.translations !== 'string') {
            for (const key in duplicate.translations) {
                duplicate.translations[key] += str.get(key as Language);
            }
            return duplicate as this;
        }

        duplicate.translations = duplicate.translations + str.toString();
        return duplicate as this;
    }

    append(...str: (string | TranslatedString)[]): this {
        let duplicate = this;
        for (const s of str) {
            duplicate = duplicate._append(s);
        }
        return duplicate as this;
    }
}

export class TranslatedStringPatchDecoderStatic implements Decoder<PatchType<TranslatedString>> {
    decode(data: Data): PatchType<TranslatedString> {
        if (typeof data.value === 'string') {
            // Allowed
            return new TranslatedStringPatch(data.value);
        }

        if (typeof data.value !== 'object') {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Expected an object',
                field: data.currentField,
            });
        }

        const dictionary: PatchType<TranslatedString> = new TranslatedStringPatch({});
        for (const key in data.value) {
            if (Object.prototype.hasOwnProperty.call(data.value, key)) {
                if (key === '_isPatch') {
                    continue;
                }
                const language = new EnumDecoder(Language).decode(
                    new ObjectData(key, data.context, data.addToCurrentField(key)),
                );
                const str = data.field(key).nullable(StringDecoder);
                dictionary.translations[language] = str;
            }
        }

        return dictionary;
    }

    patchType() {
        return TranslatedStringPatchDecoder;
    }

    patchIdentifier(): Decoder<string | number> {
        throw new Error('A patched translated string can not be used inside a PatchableArray');
    }
}

export const TranslatedStringPatchDecoder = new TranslatedStringPatchDecoderStatic();

export class TranslatedStringDecoderStatic implements Decoder<TranslatedString> {
    patchType() {
        return TranslatedStringPatchDecoder;
    }

    patchIdentifier(): Decoder<string | number> {
        throw new Error('A translated string can not be used inside a PatchableArray');
    }

    decode(data: Data): TranslatedString {
        if (typeof data.value === 'string') {
            // Allowed
            return new TranslatedString(data.value);
        }

        if (typeof data.value !== 'object') {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Expected an object (preferred) or string',
                field: data.currentField,
            });
        }

        const dictionary: { [key in Language]?: string } = {};
        for (const key in data.value) {
            if (Object.prototype.hasOwnProperty.call(data.value, key)) {
                const language = new EnumDecoder(Language).decode(
                    new ObjectData(key, data.context, data.addToCurrentField(key)),
                );
                const str = data.field(key).string;
                dictionary[language] = str;
            }
        }

        return new TranslatedString(dictionary);
    }
}
export const TranslatedStringDecoder = new TranslatedStringDecoderStatic();
