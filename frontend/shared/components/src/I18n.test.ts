import { I18n } from '@stamhoofd/frontend-i18n/I18n.ts';
import { Country } from '@stamhoofd/types/Country';
import { describe, expect, test } from 'vitest';

test('loaded resolves when the first locale is set', async () => {
    const i18n = new I18n();
    const texts: string[] = [];
    const shown = i18n.loaded.then(() => texts.push(i18n.$t('%X2')));

    await Promise.resolve();
    expect(texts).toEqual([]);

    i18n.loadLocale('test', 'nl-BE', { '%X2': 'Er is een fout opgetreden' });
    i18n.setLocale('nl-BE', 'nl', Country.Belgium);
    await shown;
    expect(texts).toEqual(['Er is een fout opgetreden']);
});

describe('frontend translation replacements', () => {
    test('preserves literal keys, repeated placeholders, empty and stringifiable values', () => {
        const i18n = new I18n();
        expect(i18n.replace('{a.b} {a.b}/{empty}/{value}/{missing}', {
            'a.b': 'Jan', 'empty': '', 'value': { toString: () => '42' },
        })).toBe('Jan Jan//42/{missing}');
    });

    test('preserves sequential replacements without mutating literal arguments', () => {
        const i18n = new I18n();
        const replacements = { first: '{second}', second: 'Jan' };
        expect(i18n.replace('{first}', replacements)).toBe('Jan');
        expect(replacements).toEqual({ first: '{second}', second: 'Jan' });
        expect(i18n.replace('{first}')).toBe('{first}');
    });
});
