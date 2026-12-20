import { StringCompare } from '@stamhoofd/utility';

/**
 * Lowercase, without accents, hyphens and spaces, so “email” and “e mail” find “E-mailadres”.
 */
export function normalizeFilterSearch(text: string): string {
    return StringCompare.normalize(text).replace(/[\s\-\u2010-\u2015]+/g, '');
}

/**
 * Whether a normalized search query (see normalizeFilterSearch) appears in one of the texts, such as the name, keywords
 * or group title of a filter.
 */
export function matchesFilterSearch(search: string, texts: (string | undefined)[]): boolean {
    return texts.some(text => text !== undefined && normalizeFilterSearch(text).includes(search));
}
