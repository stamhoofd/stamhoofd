import { StringCompare } from '@stamhoofd/utility';

const wordSeparators = /[\s\-\u2010-\u2015]+/g;

/**
 * Lowercase, without accents, hyphens and spaces, so “email” and “e mail” find “E-mailadres”.
 */
export function normalizeFilterSearch(text: string): string {
    return StringCompare.normalize(text).replace(wordSeparators, '');
}

/**
 * Whether a normalized search query (see normalizeFilterSearch) appears in one of the texts, such as the name or
 * keywords of a filter.
 */
export function matchesFilterSearch(search: string, texts: (string | undefined)[]): boolean {
    return texts.some(text => text !== undefined && normalizeFilterSearch(text).includes(search));
}

/**
 * Whether a normalized search query starts at the start of a word of the text, such as “adres” in “Adres”, but not
 * “gegevens” in “Persoonsgegevens”. The query can continue into the next words.
 */
export function matchesFilterSearchAtWordStart(search: string, text: string): boolean {
    const words = text.split(wordSeparators);
    return words.some((_, index) => normalizeFilterSearch(words.slice(index).join('')).startsWith(search));
}
