import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { build } from 'vite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { filterLocalesPlugin } from './filterLocalesPlugin.ts';

describe('filterLocalesPlugin', () => {
    let root: string;

    beforeEach(() => {
        root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'filter-locales-')));
        write('index.html', '<script type="module" src="./main.js"></script>');
        write('main.js', `
            import { used } from './library.js';
            export const load = async language => (await import(\`./locales/\${language}.json\`)).default;
            globalThis.app = { load, used, lazy: () => import('./lazy.js') };
        `);
        write('library.js', `
            export const used = () => $t('%1');
            export const treeShaken = () => $t('%2');
        `);
        write('lazy.js', 'export const lazy = () => $t("%a3");');
        for (const language of ['nl', 'fr']) {
            write(`locales/${language}.json`, JSON.stringify({
                '%1': `${language} "used" \`text\` \${here}\n</script>`,
                '%2': `${language} tree shaken`,
                '%a3': `${language} lazy`,
                '%a': `${language} prefix of another key`,
                '%x7': `${language} unused`,
                '07958263-0cd9-4663-9932-09bc76de4987': `${language} older key`,
            }));
        }
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    function write(file: string, contents: string) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), contents);
    }

    /** Builds the app and returns the contents and file name of every locale. */
    async function buildLocales(outDir: string, { localesDir = 'locales', manualChunks }: { localesDir?: string; manualChunks?: (id: string) => string | undefined } = {}) {
        await build({
            root,
            configFile: false,
            logLevel: 'silent',
            build: { outDir, sourcemap: true, rollupOptions: { output: { manualChunks } } },
            plugins: [filterLocalesPlugin({ localesDir: path.join(root, localesDir) })],
        });

        const assets = path.join(root, outDir, 'assets');
        const locales: Record<string, { file: string; translations: Record<string, string> }> = {};
        for (const file of fs.readdirSync(assets)) {
            const language = /^(nl|fr)-.*\.js$/.exec(file)?.[1];
            if (language) {
                // eslint-disable-next-line no-unsanitized/method -- Imports the output of the build above.
                const module = await import(/* @vite-ignore */ pathToFileURL(path.join(assets, file)).href) as { default: Record<string, string> };
                locales[language] = { file, translations: module.default };
            }
        }
        return locales;
    }

    test('only keeps the translations in the code of the build, also of lazy chunks', async () => {
        const { nl, fr } = await buildLocales('dist');

        const olderKey = '07958263-0cd9-4663-9932-09bc76de4987';
        expect(nl.translations).toEqual({ '%1': 'nl "used" `text` ${here}\n</script>', '%a3': 'nl lazy', [olderKey]: 'nl older key' });
        expect(fr.translations).toEqual({ '%1': 'fr "used" `text` ${here}\n</script>', '%a3': 'fr lazy', [olderKey]: 'fr older key' });
    });

    test('changes the file name when the code uses other translations', async () => {
        const before = await buildLocales('dist-before');
        write('lazy.js', 'export const lazy = () => $t("%a3") + $t("%x7");');
        const after = await buildLocales('dist-after');

        expect(after.nl.translations['%x7']).toBe('nl unused');
        expect(after.nl.file).not.toBe(before.nl.file);
    });

    test('fails when a locale shares its chunk with other code, because that code would be lost', async () => {
        await expect(buildLocales('dist', { manualChunks: id => /nl\.json|library\.js/.test(id) ? 'shared' : undefined })).rejects.toThrow('to have its own chunk');
    });

    test('fails when the build has no locales of the configured folder, because it would include all translations', async () => {
        await expect(buildLocales('dist', { localesDir: 'moved' })).rejects.toThrow('Found no locale files');
    });
});
