import fs from 'fs';
import { expect, it } from 'vitest';
import { getFilesToSearch, translatableFileTypes } from '../shared/get-files-to-search.js';

/**
 * Matches the start of a `$t(` call that passes a string literal, capturing the opening quote.
 */
const literalKeyStart = /\$t\(\s*(['"`])/g;

/**
 * Returns the source text of every `$t(...)` literal that contains a backslash.
 *
 * The extractor stores the literal source text of the argument as the translation value, while the
 * running code sees the string the escape stands for. So `$t('Foto\'s')` either stores the escape
 * itself as the value, or - when the escape hides the closing quote - makes the key regexes in
 * replace-keys-with-uuid.ts miss the call entirely, leaving it untranslated in every language without warning.
 */
function findEscapedTranslationKeyUsages(fileContent: string): Set<string> {
    const escaped = new Set<string>();

    for (const match of fileContent.matchAll(literalKeyStart)) {
        const quote = match[1];
        const start = match.index + match[0].length;
        let hasBackslash = false;

        for (let index = start; index < fileContent.length; index++) {
            const char = fileContent[index];

            if (char === '\\') {
                hasBackslash = true;
                index++;
                continue;
            }
            if (char === quote) {
                if (hasBackslash) {
                    escaped.add(fileContent.slice(start, index));
                }
                break;
            }
            // Only a template literal may span lines, so anything else is not a literal key.
            if (char === '\n' && quote !== '`') {
                break;
            }
        }
    }

    return escaped;
}

it('finds literals whose source text differs from the string the code sees', () => {
    expect(findEscapedTranslationKeyUsages(`$t('Foto\\'s')`)).toEqual(new Set([`Foto\\'s`]));
    expect(findEscapedTranslationKeyUsages('$t(`Eerste regel\\nTweede regel`)')).toEqual(new Set(['Eerste regel\\nTweede regel']));
    expect(findEscapedTranslationKeyUsages('$t(\n    "Op een eigen regel\\tgezet",\n)')).toEqual(new Set(['Op een eigen regel\\tgezet']));
});

it('accepts literals that need no escape', () => {
    expect(findEscapedTranslationKeyUsages(`$t('Foto’s')`)).toEqual(new Set());
    expect(findEscapedTranslationKeyUsages('$t(`Eerste regel\nTweede regel`)')).toEqual(new Set());
    expect(findEscapedTranslationKeyUsages(`$t("Foto's")`)).toEqual(new Set());
});

it('has no escaped $t() literals anywhere in the code base', () => {
    const offenders: string[] = [];

    for (const filePath of getFilesToSearch(translatableFileTypes)) {
        for (const key of findEscapedTranslationKeyUsages(fs.readFileSync(filePath, 'utf8'))) {
            offenders.push(`${filePath}: ${key}`);
        }
    }

    expect(offenders).toEqual([]);
});
