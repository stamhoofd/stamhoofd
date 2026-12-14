import { TranslationManager } from './auto-translate/TranslationManager.js';
import { needsNamespaceTranslation } from './auto-translate/needs-namespace-translation.js';
import { isBase62 } from './replace-keys/base62.js';
import { getDefaultTranslations, getTranslationsWithPath } from './replace-keys/get-translations-with-path.js';
import { findDuplicateKeys } from './replace-keys/merge-duplicates.js';
import { findTranslationKeyUsages, findUnusedTranslationKeys } from './replace-keys/replace-keys-with-uuid.js';
import { translationKeys } from './replace-keys/unused-keys.js';
import { globals } from './shared/globals.js';
import type { Translations } from './types/Translations.js';

export type LocaleResolver = (country: string, language: string, namespace: string) => Promise<Record<string, unknown>>;

/** Read source files only: no credentials, locale build or translation requests. */
export async function translationsPrepared(resolve: LocaleResolver): Promise<boolean> {
    const { translations } = getDefaultTranslations();
    const dictionaries = getTranslationsWithPath();
    const keys = translationKeys(dictionaries);
    if ([...keys].some(key => !isBase62(key))) return false;
    if ((await findDuplicateKeys(dictionaries)).size) return false;
    let missing = false;
    const unused = await findUnusedTranslationKeys(keys, undefined, undefined, (content) => {
        for (const key of findTranslationKeyUsages(content)) {
            if (!translations.get(key)) missing = true;
        }
    });
    if (missing || unused.size) return false;

    const [language, country] = globals.DEFAULT_LOCALE.split('-');
    const manager = new TranslationManager();
    const resolved = new Map<string, Translations>();
    for (const namespace of manager.namespaces) {
        const dictionary = await resolve(country, language, namespace);
        resolved.set(namespace, new Map(Object.entries(dictionary).filter((entry): entry is [string, string] => typeof entry[1] === 'string')));
    }

    let prepared = true;
    manager.iterateNonDefaultLocalesWithNamespace((locale, namespace) => {
        if (!prepared) return;
        const texts = resolved.get(namespace)!;
        const defaults = namespace === globals.DEFAULT_NAMESPACE ? undefined : resolved.get(globals.DEFAULT_NAMESPACE);
        const manual = manager.readSource(locale, namespace);
        const machine = manager.readMachineTranslationDictionary(locale, namespace);
        for (const [key, { original }] of machine) {
            if (texts.get(key) !== original) {
                prepared = false;
                return;
            }
        }
        for (const key of texts.keys()) {
            if (!manual.has(key) && !machine.has(key) && needsNamespaceTranslation(key, texts, defaults)) {
                prepared = false;
                return;
            }
        }
    });
    return prepared;
}
