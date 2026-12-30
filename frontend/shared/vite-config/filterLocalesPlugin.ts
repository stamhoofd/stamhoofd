import fs from 'fs/promises';
import path from 'path';
import type { Plugin } from 'vite';

const translationKeyPattern = /%[0-9a-z]+/gi;
const onlyTranslationKeyPattern = /^%[0-9a-z]+$/i;

/**
 * Only keeps the translations an app uses in the locale JSON files (loaded by I18nController via a dynamic import).
 *
 * The locale files contain the texts of every app and the backend. This plugin looks for translation keys in the code
 * that ends up in the build, so after tree shaking. A key that is not literally in the code is removed, and the user would
 * see the key instead of the text: the lint rule stamhoofd/no-dynamic-t prevents that. The few keys in an older format
 * are always kept.
 *
 * It runs in renderChunk because the file name still has to change when the remaining translations change.
 */
export function filterLocalesPlugin(options: { localesDir: string }): Plugin {
    const localesDir = path.resolve(options.localesDir) + path.sep;
    let usedKeys: Set<string> | null = null;

    function isLocale(id: string) {
        return path.normalize(id).startsWith(localesDir) && id.endsWith('.json');
    }

    return {
        name: 'stam-filter-locales',
        apply: 'build',
        renderStart() {
            usedKeys = null;
        },
        async renderChunk(_code, chunk, _outputOptions, { chunks }) {
            const locale = chunk.moduleIds.find(isLocale);
            if (!locale) {
                return null;
            }

            if (chunk.moduleIds.length !== 1 || chunk.exports.join() !== 'default') {
                this.error(`Expected ${locale} to have its own chunk with only a default export, so its translations can be filtered. Found ${chunk.moduleIds.length} modules and the exports ${chunk.exports.join(', ')}.`);
            }

            if (!usedKeys) {
                usedKeys = new Set();
                for (const { modules } of Object.values(chunks)) {
                    for (const [id, { code }] of Object.entries(modules)) {
                        if (code && !isLocale(id)) {
                            for (const key of code.match(translationKeyPattern) ?? []) {
                                usedKeys.add(key);
                            }
                        }
                    }
                }
            }

            const translations = JSON.parse(await fs.readFile(locale, 'utf8')) as Record<string, string>;
            const used = Object.fromEntries(Object.entries(translations).filter(([key]) => usedKeys!.has(key) || !onlyTranslationKeyPattern.test(key)));

            return {
                code: `export default JSON.parse(${JSON.stringify(JSON.stringify(used))});\n`,
                map: { mappings: '' },
            };
        },
        generateBundle() {
            if (!usedKeys) {
                this.error(`Found no locale files of ${localesDir} in the build, so no translations were filtered.`);
            }
        },
    };
}
