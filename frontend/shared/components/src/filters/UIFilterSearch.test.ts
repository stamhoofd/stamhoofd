import { describe, expect, test } from 'vitest';
import { findFilterSearchMatch, matchesFilterSearch, normalizeFilterSearch } from './UIFilterSearch';

function match(query: string, text: string) {
    const found = findFilterSearchMatch(normalizeFilterSearch(query), text);
    return found ? text.slice(found.start, found.end) : null;
}

describe('findFilterSearchMatch', () => {
    test('a search shorter than three characters only matches from the start of a word', () => {
        expect(match('ge', 'Huidige inschrijving')).toBeNull();
        expect(match('ge', 'Gemeente')).toBe('Ge');
        expect(match('ge', 'Leeftijd gemeente')).toBe('ge');
        expect(matchesFilterSearch('ge', ['Huidige inschrijving'])).toBe(false);
    });

    test('a search of three characters or more also matches inside a word', () => {
        expect(match('lei', 'Begeleider')).toBe('lei');
        expect(match('dige', 'Huidige inschrijving')).toBe('dige');
    });

    test('ignores accents, hyphens and spaces, and returns the part of the text that matched', () => {
        expect(match('email', 'E-mailadres lid')).toBe('E-mail');
        expect(match('e mail', 'E-mailadres lid')).toBe('E-mail');
        expect(match('adresl', 'E-mailadres lid')).toBe('adres l');
        expect(match('allergieen', 'Allergieën')).toBe('Allergieën');
    });

    test('a word also starts after punctuation', () => {
        expect(match('of', 'Filtergroep (en/of)')).toBe('of');
        expect(match('en', 'Filtergroep (en/of)')).toBe('en');
    });

    test('returns the first match that follows the rule', () => {
        expect(match('ge', 'Huidige gemeente')).toBe('ge');
        expect(findFilterSearchMatch('ge', 'Huidige gemeente')).toEqual({ start: 8, end: 10 });
    });

    test('matches nothing for an empty search', () => {
        expect(findFilterSearchMatch('', 'Gemeente')).toBeNull();
    });
});
