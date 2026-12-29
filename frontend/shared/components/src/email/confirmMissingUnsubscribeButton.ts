import { LanguageHelper } from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import { CenteredMessage } from '../overlays/CenteredMessage';

/**
 * Warn that the message has no unsubscribe button. Only for platform admins: the backend refuses it for others.
 * Pass the languages that miss it when the message is translated: the editor only shows one of them.
 */
export async function confirmMissingUnsubscribeButton({ confirmText, languages = [] }: { confirmText: string; languages?: Language[] }): Promise<boolean> {
    let description = $t('%aZe');
    if (languages.length > 0) {
        description += ' ' + $t('%aZi', { languages: languages.map(language => LanguageHelper.getName(language)).join(', ') });
    }
    return await CenteredMessage.confirm({
        title: $t('%aZg'),
        description,
        confirmText,
    });
}
