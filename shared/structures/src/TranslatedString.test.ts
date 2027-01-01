import { Language } from '@stamhoofd/types/Language';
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

describe('TranslatedString.isEqual', () => {
    it('compares the text of every language', () => {
        const name = new TranslatedString({ nl: 'Eetfestijn', fr: 'Souper' });
        expect(name.isEqual(new TranslatedString({ fr: 'Souper', nl: 'Eetfestijn' }))).toBe(true);
        expect(name.isEqual(new TranslatedString({ nl: 'Eetfestijn', fr: 'Repas' }))).toBe(false);
        expect(name.isEqual(new TranslatedString({ nl: 'Eetfestijn', en: 'Souper' }))).toBe(false);
        expect(name.isEqual(new TranslatedString({ nl: 'Eetfestijn' }))).toBe(false);
    });

    it('is not equal to the same text without a language', () => {
        expect(new TranslatedString('Kamp').isEqual(new TranslatedString('Kamp'))).toBe(true);
        expect(new TranslatedString('Kamp').isEqual(new TranslatedString({ nl: 'Kamp' }))).toBe(
            false,
        );
    });
});

describe('TranslatedString.map', () => {
    it('changes the text of every language', () => {
        const copy = (text: string) => text + ' 2';
        expect(new TranslatedString('Kamp').map(copy)).toEqual(new TranslatedString('Kamp 2'));
        expect(new TranslatedString({ nl: 'Kamp', fr: 'Camp' }).map(copy)).toEqual(
            new TranslatedString({ nl: 'Kamp 2', fr: 'Camp 2' }),
        );
    });
});

describe('TranslatedString.isEmpty', () => {
    it('is only empty without a text in any language', () => {
        expect(new TranslatedString('').isEmpty).toBe(true);
        expect(new TranslatedString({ nl: '', fr: ' ' }).isEmpty).toBe(true);
        expect(new TranslatedString({ nl: 'Kamp', fr: '' }).isEmpty).toBe(false);
    });
});

describe('TranslatedString.encode', () => {
    it('never returns its own translations, which can be reactive', () => {
        const translations = new Proxy({ nl: 'Kamp', fr: 'Camp' }, {});
        const encoded = new TranslatedString(translations).encode({ version: 0 });
        expect(structuredClone(encoded)).toEqual({ nl: 'Kamp', fr: 'Camp' });
    });
});

describe('TranslatedString.get', () => {
    it('shows another language while a translation is not written yet', () => {
        const name = new TranslatedString({ nl: 'Podium', fr: '' });
        expect(name.get(Language.French)).toBe('Podium');
        expect(name.getIfExists(Language.French)).toBe('');
        expect(new TranslatedString({ nl: '', fr: '' }).get(Language.French)).toBe('');
    });
});

describe('TranslatedString.isEqualInEveryLanguage', () => {
    it.each([
        ['Balkon', 'Balkon', true],
        ['Balkon', 'Zaal', false],
        ['Balkon', { nl: 'Balkon', fr: 'Balcon' }, false],
        ['Balkon', { nl: 'Balkon', fr: 'Balkon' }, true],
        [{ nl: 'Balkon', fr: 'Balcon' }, { fr: 'Balcon', nl: 'Balkon' }, true],
        [{ nl: 'Balkon', fr: 'Balcon' }, { nl: 'Loge', fr: 'Balcon' }, false],
    ])('compares %j and %j', (a, b, expected) => {
        expect(new TranslatedString(a).isEqualInEveryLanguage(new TranslatedString(b))).toBe(
            expected,
        );
    });
});

describe('TranslatedString.isEqualInSomeLanguage', () => {
    const isEqual = (
        a: ConstructorParameters<typeof TranslatedString>[0],
        b: ConstructorParameters<typeof TranslatedString>[0],
    ) => new TranslatedString(a).isEqualInSomeLanguage(new TranslatedString(b));

    it('compares what is visible in every language', () => {
        expect(isEqual('Balkon', 'Balkon')).toBe(true);
        expect(isEqual('Balkon', 'Zaal')).toBe(false);
        expect(isEqual({ nl: 'Balkon', fr: 'Balcon' }, { nl: 'Loge', fr: 'Balcon' })).toBe(true);
        expect(isEqual({ nl: 'Balkon', fr: 'Balcon' }, { nl: 'Loge', fr: 'Loge' })).toBe(false);
        // Without a translation everyone sees the same text
        expect(isEqual('Balcon', { nl: 'Loge', fr: 'Balcon' })).toBe(true);
    });
});
