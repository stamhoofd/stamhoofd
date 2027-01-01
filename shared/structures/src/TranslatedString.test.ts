import { TranslatedString } from './TranslatedString.js';

describe('TranslatedString.hasMinimumLength', () => {
    it('is false without any translation', () => {
        expect(new TranslatedString().hasMinimumLength(2)).toBe(false);
        expect(new TranslatedString({}).hasMinimumLength(2)).toBe(false);
    });

    it('measures an untranslated string', () => {
        expect(new TranslatedString('A').hasMinimumLength(2)).toBe(false);
        expect(new TranslatedString(' A ').hasMinimumLength(2)).toBe(false);
        expect(new TranslatedString('Kamp').hasMinimumLength(2)).toBe(true);
    });

    it('requires every translation to be long enough', () => {
        expect(
            new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' }).hasMinimumLength(2),
        ).toBe(true);
        expect(new TranslatedString({ nl: 'Zomerkamp', en: 'X' }).hasMinimumLength(2)).toBe(false);
    });
});

describe('TranslatedString.withoutEmptyLanguages', () => {
    it('only keeps the languages with a text', () => {
        const name = new TranslatedString({ nl: 'Kapoenen', en: '', fr: ' ' });
        expect(name.withoutEmptyLanguages()).toEqual(new TranslatedString({ nl: 'Kapoenen' }));
    });

    it('keeps an untranslated string', () => {
        expect(new TranslatedString('Kapoenen').withoutEmptyLanguages().toString()).toBe(
            'Kapoenen',
        );
    });
});
