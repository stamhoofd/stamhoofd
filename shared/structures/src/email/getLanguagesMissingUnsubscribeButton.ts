import type { Language } from '@stamhoofd/types/Language';

import type { EmailContent } from './EmailContent.js';

const replacement = '{{unsubscribeUrl}}';

function isMissing({ html, text }: { html: string | null; text: string | null }) {
    return (!!html && !html.includes(replacement)) || (!!text && !text.includes(replacement));
}

/**
 * The languages of which the content misses a button or link to unsubscribe. Starts with the language of the default
 * content, which is null when the content is untranslated.
 */
export function getLanguagesMissingUnsubscribeButton(email: {
    language: Language | null;
    html: string | null;
    text: string | null;
    translations: Map<Language, EmailContent>;
}): (Language | null)[] {
    const languages: (Language | null)[] = isMissing(email) ? [email.language] : [];
    for (const [language, content] of email.translations) {
        if (isMissing(content)) {
            languages.push(language);
        }
    }
    return languages;
}
