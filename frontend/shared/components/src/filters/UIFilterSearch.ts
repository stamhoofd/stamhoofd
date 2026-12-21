import { StringCompare } from '@stamhoofd/utility';

const wordSeparators = /[\s\-\u2010-\u2015]+/g;
const wordSeparator = /^[\s\-\u2010-\u2015]$/;
// Including combining accents, which are separate characters in a decomposed text
const letterOrDigit = /^[\p{L}\p{M}\p{N}]$/u;

/**
 * From this length, a search also matches a name or keyword inside a word, and it matches the title of a group (from
 * the start of a word). A shorter search only matches a name or keyword from the start of a word.
 */
export const minimumFilterSearchLengthInsideWord = 3;

/**
 * Lowercase, without accents, hyphens and spaces, so “email” and “e mail” find “E-mailadres”.
 */
export function normalizeFilterSearch(text: string): string {
    return StringCompare.normalize(text).replace(wordSeparators, '');
}

/** A part of a text, from `start` up to but not including `end`. */
export type FilterSearchMatch = { start: number; end: number };

type NormalizedCharacter = { character: string; start: number; end: number; wordStart: boolean };

/** The text as normalizeFilterSearch writes it, per character, with where it comes from in the text. */
function normalizeWithPositions(text: string): NormalizedCharacter[] {
    const characters: NormalizedCharacter[] = [];
    let wordStart = true;
    let start = 0;
    for (const original of text) {
        const end = start + original.length;
        if (wordSeparator.test(original)) {
            wordStart = true;
        } else {
            for (const character of StringCompare.normalize(original)) {
                characters.push({ character, start, end, wordStart });
            }
            // A word also starts after punctuation, such as “of” in “Filtergroep (en/of)”
            wordStart = !letterOrDigit.test(original);
        }
        start = end;
    }
    return characters;
}

/**
 * Where a normalized search query (see normalizeFilterSearch) matches the name or a keyword of a filter, or null. A
 * search shorter than three characters only matches from the start of a word, such as “ge” in “Gemeente” but not in
 * “Huidige inschrijving”. A longer search also matches inside a word. The match can continue into the next words, and
 * includes the hyphens and spaces it skipped.
 */
export function findFilterSearchMatch(search: string, text: string): FilterSearchMatch | null {
    if (!search) {
        return null;
    }
    const characters = normalizeWithPositions(text);
    const normalized = characters.map(c => c.character).join('');
    for (let index = normalized.indexOf(search); index !== -1; index = normalized.indexOf(search, index + 1)) {
        if (search.length >= minimumFilterSearchLengthInsideWord || characters[index].wordStart) {
            return { start: characters[index].start, end: characters[index + search.length - 1].end };
        }
    }
    return null;
}

/**
 * Whether a normalized search query matches one of the texts, such as the name or keywords of a filter. See
 * findFilterSearchMatch.
 */
export function matchesFilterSearch(search: string, texts: (string | undefined)[]): boolean {
    return texts.some(text => text !== undefined && findFilterSearchMatch(search, text) !== null);
}

/**
 * Whether a normalized search query starts at the start of a word of the text, such as “adres” in “Adres”, but not
 * “gegevens” in “Persoonsgegevens”. The query can continue into the next words.
 */
export function matchesFilterSearchAtWordStart(search: string, text: string): boolean {
    const words = text.split(wordSeparators);
    return words.some((_, index) => normalizeFilterSearch(words.slice(index).join('')).startsWith(search));
}
