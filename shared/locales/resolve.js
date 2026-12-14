import { promises as fs } from 'fs';
import path from 'node:path';

async function readJson(file, fileContents) {
    if (!fileContents.has(file)) {
        fileContents.set(file, await fs.readFile(file, 'utf8'));
    }
    // Merging and replacements mutate nested values in the returned dictionary.
    return JSON.parse(fileContents.get(file));
}

async function fileExists(file) {
    try {
        await fs.access(file, fs.constants.F_OK);
        return true;
    } catch (e) {
        // ignore
    }
    return false;
}

function mergeObjects(into, from, missingOnly = false) {
    if (
        typeof into !== 'object'
        || Array.isArray(into)
        || into === null
    ) {
        if (from === '' && typeof into === 'string') {
            // Do not override empty values
            return into;
        }

        if (typeof into === 'string' && into.length > 0 && missingOnly) {
            // Do not override
            return into;
        }

        // Override full variable
        return from;
    }

    if (
        typeof from !== 'object'
        || Array.isArray(from)
        || from === null
    ) {
        // Override full variable

        console.warn('Type mismatch in merge operation', into, from);
        return from;
    }

    for (const key in from) {
        if (!Object.prototype.hasOwnProperty.call(from, key)) {
            // Not own property
            continue;
        }

        if (Object.prototype.hasOwnProperty.call(into, key)) {
            // Merge again
            into[key] = mergeObjects(into[key], from[key], missingOnly);
        } else {
            into[key] = from[key];
        }
    }

    return into;
}

function replaceValues(object, callback) {
    for (const key in object) {
        if (!Object.prototype.hasOwnProperty.call(object, key)) {
            // Not own property
            continue;
        }

        if (typeof object[key] === 'object') {
            replaceValues(object[key], callback);
        } else {
            object[key] = callback(object[key]);
        }
    }
}

const fallbackLanguages = ['en', 'nl'];

function runReplacements(json) {
    const replacements = json.replacements;
    if (replacements) {
        const keys = Object.keys(replacements);

        // Sort keys from longest to shortest, then from caps to no caps, then alphabetically
        keys.sort((a, b) => {
            // Remove any parts between ( and ) (special regex syntax)
            a = a.replace(/\(.*?\)/g, '');
            b = b.replace(/\(.*?\)/g, '');

            if (a.length !== b.length) {
                return b.length - a.length; // longer keys first
            }
            return a.localeCompare(b, undefined, { caseFirst: 'upper' }); // alphabetically
        });

        const patterns = keys.map(key => [new RegExp(`${key}(?![^{]*})`, 'g'), replacements[key]]);
        replaceValues(json, (value) => {
            if (typeof value !== 'string') {
                return value;
            }

            for (const [pattern, replacement] of patterns) {
                value = value.replaceAll(pattern, replacement);
            }

            return value;
        });
    }
    delete json.replacements;
}

async function build(fileContents, country, language, namespace, skipFallbackLanguages, skipNamespaces, skipReplace) {
    const locale = language + '-' + country;
    let json = {};

    if (namespace) {
        if (skipNamespaces && skipNamespaces.includes(namespace)) {
            throw new Error('Circular dependency detected: ' + skipNamespaces.join(' -> ') + ' -> ' + namespace);
        }
        // Start with inheriting from the non namespaced version
        json = mergeObjects(json,
            await build(
                fileContents,
                country,
                language,
                null,
                skipFallbackLanguages,
                [...skipNamespaces || [], namespace],
                true, // do not replace translations from the default namespace
            ),
        );
    }

    const folder = path.join(import.meta.dirname, 'src', namespace ?? '');

    // base
    if (await fileExists(folder + '/base.json')) {
        const specifics = await readJson(folder + '/base.json', fileContents);
        if ('extends' in specifics) {
            if (!Array.isArray(specifics.extends)) {
                throw new Error('Invalid extends in ' + folder + '/base.json');
            }
            for (const extend of specifics.extends) {
                const extendJson = await build(
                    fileContents,
                    country,
                    language,
                    extend,
                    skipFallbackLanguages, [...skipNamespaces || [], namespace],
                    true, // do not replace translations from the extended namespaces
                );
                json = mergeObjects(json, extendJson);
            }
        }
        json = mergeObjects(json, specifics);
    }

    // machine translations of language file
    const machineLanguageFile = `${folder}/machine-${language}.json`;
    if (await fileExists(machineLanguageFile)) {
        const specifics = await readMachineTranslations(machineLanguageFile, fileContents);
        json = mergeObjects(json, specifics);
    }

    // machine translations of locale file (before normal language to simplify changes in the language file because machine translations duplicate everything atm)
    const machineLocaleFile = `${folder}/machine-${locale}.json`;
    if (await fileExists(machineLocaleFile)) {
        const specifics = await readMachineTranslations(machineLocaleFile, fileContents);
        json = mergeObjects(json, specifics);
    }

    // language
    if (await fileExists(folder + '/' + language + '.json')) {
        const specifics = await readJson(folder + '/' + language + '.json', fileContents);
        json = mergeObjects(json, specifics);
    }

    // locale
    if (await fileExists(folder + '/' + locale + '.json')) {
        const specifics = await readJson(folder + '/' + locale + '.json', fileContents);
        json = mergeObjects(json, specifics);
    }

    if (!skipReplace) {
        runReplacements(json);
    }

    // If we still have missing translations, fall back to the fallback languages, by only setting missing values
    if (!skipFallbackLanguages) {
        for (const fallbackLanguage of [...fallbackLanguages].reverse()) {
            if (fallbackLanguage === language) {
                continue;
            }

            json = mergeObjects(
                json,
                await build(fileContents, country, fallbackLanguage, namespace, true, skipNamespaces, skipReplace),
                true, // missing only
            );
        }
    }

    return json;
}

/** Resolve source dictionaries in memory, sharing a file cache for one build or inspection. */
export function createLocaleResolver() {
    const fileContents = new Map();
    return async (country, language, namespace) => {
        const json = await build(fileContents, country, language, namespace);
        replaceValues(json, (value) => {
            if (typeof value !== 'string') return value;
            return value.replace(/\\r\\n|\\r|\\n/g, '\n');
        });
        return json;
    };
}

async function readMachineTranslations(machineLanguageFile, fileContents) {
    const dictonary = await readJson(machineLanguageFile, fileContents);
    return Object.fromEntries(
        Object.entries(
            dictonary,
        ).map(([key, value]) => {
            return [key, value.translation];
        }),
    );
}
