import { Language } from '@stamhoofd/types/Language';

import { EmailContent } from './EmailContent.js';
import { getLanguagesMissingUnsubscribeButton } from './getLanguagesMissingUnsubscribeButton.js';

describe('getLanguagesMissingUnsubscribeButton', () => {
    const complete = { html: '<p>{{unsubscribeUrl}}</p>', text: '{{unsubscribeUrl}}' };

    test.each([
        ['nothing is missing', complete, []],
        ['the html misses it', { ...complete, html: '<p>Hi</p>' }, [Language.Dutch]],
        ['the text misses it', { ...complete, text: 'Hi' }, [Language.Dutch]],
        ['the content is empty', { html: '', text: null }, []],
    ])('default content: %s', (_, content, expected) => {
        expect(
            getLanguagesMissingUnsubscribeButton({
                ...content,
                language: Language.Dutch,
                translations: new Map(),
            }),
        ).toEqual(expected);
    });

    test('returns null for untranslated content', () => {
        expect(
            getLanguagesMissingUnsubscribeButton({
                html: '<p>Hi</p>',
                text: 'Hi',
                language: null,
                translations: new Map(),
            }),
        ).toEqual([null]);
    });

    test('returns only the translations that miss it', () => {
        expect(
            getLanguagesMissingUnsubscribeButton({
                ...complete,
                language: Language.Dutch,
                translations: new Map([
                    [Language.French, EmailContent.create({ ...complete, text: 'Salut' })],
                    [Language.English, EmailContent.create(complete)],
                ]),
            }),
        ).toEqual([Language.French]);
    });
});
