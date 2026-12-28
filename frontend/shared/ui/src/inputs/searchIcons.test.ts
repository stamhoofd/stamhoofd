import { expect, test } from 'vitest';
import { getPickerIcons } from './getPickerIcons.ts';
import { searchIcons } from './searchIcons.ts';

const icons = [
    { name: 'football', label: 'Voetbal', keywords: 'bal, sport, training' },
    { name: 'music', label: 'Muziek', keywords: 'repetitie, concert, optreden' },
    { name: 'theater', label: 'Théâtre', keywords: 'toneel, voorstelling, muziek' },
    { name: 'tent', label: 'Tent', keywords: 'kamp, bivak, lange tocht' },
];

/** A release replaces the Dutch texts in the sources with translation keys. */
const [dutch] = Object.values(import.meta.glob<Record<string, string>>('../../../../../shared/locales/src/nl.json', { eager: true, import: 'default' }));
function translate(text: string) {
    return dutch![text] ?? text;
}

function search(query: string) {
    return searchIcons(icons, query).map(icon => icon.name);
}

test.each([
    ['', ['football', 'music', 'theater', 'tent']],
    ['  ', ['football', 'music', 'theater', 'tent']],
    ['repetitie', ['music']],
    ['REPET', ['music']],
    ['theatre', ['theater']],
    // Another form of a word
    ['concerten', ['music']],
    ['kampen', ['tent']],
    // Part of a compound word, but not for one or two letters
    ['etbal', ['football']],
    ['al', []],
    // The middle of a word is something else
    ['epetiti', []],
    // A longer compound word than the icon has
    ['voetballen', ['football']],
    ['zomerkamp', ['tent']],
    // The icons with every word, in any order
    ['tocht kamp', ['tent']],
    ['muziek concert', ['music']],
    // Without those, the icons with some of the words. Short words don't count.
    ['kamp 2026', ['tent']],
    ['voetbal al', ['football']],
    ['kamp concert', ['music', 'tent']],
    ['muziek kamp voorstelling', ['theater', 'music', 'tent']],
    ['onbestaand', []],
])('“%s” finds %o', (query, names) => {
    expect(search(query)).toEqual(names);
});

test('an icon with the name comes before an icon with the same keyword', () => {
    expect(search('muziek')).toEqual(['music', 'theater']);
    expect(searchIcons([...icons].reverse(), 'muziek').map(icon => icon.name)).toEqual(['music', 'theater']);
});

test.each([
    ['voetbaltornooi', 'football'],
    ['ledenvergadering', 'team'],
    ['mosselfeest', 'cutlery'],
    ['kerstdiner', 'christmas-tree'],
    ['opruimactie', 'broom'],
    ['volleybal club', 'volleyball'],
    ['zomerkamp inschrijven', 'tent'],
])('the picker shows a fitting icon for “%s” at the front: %s', (query, name) => {
    expect(searchIcons(getPickerIcons(translate), query).slice(0, 5).map(icon => icon.name)).toContain(name);
});

test('every icon of the picker exists in the icon set and is listed once', () => {
    const files = Object.keys(import.meta.glob('../../../assets/images/icons/*.svg')).map(file => file.split('/').pop()!.replace('.svg', ''));
    expect(files.length).toBeGreaterThan(0);
    const names = getPickerIcons(translate).map(icon => icon.name);
    expect(names.filter(name => !files.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    // Outlines are hard to see on a colored square
    expect(names.filter(name => files.includes(`${name}-filled`))).toEqual([]);
});
