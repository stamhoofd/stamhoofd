import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LocaleResolver } from './translations-prepared.js';
import { translationsPrepared } from './translations-prepared.js';

const resolve = vi.fn<LocaleResolver>();
vi.mock('./shared/globals.js', async (original) => {
    const { globals } = await original<typeof import('./shared/globals.js')>();
    return { globals: {
        ...globals,
        get I18NUUID_ROOT() { return root; },
        get I18NUUID_LOCALES_DIR() { return locales; },
    } };
});

let root: string;
let locales: string;

function write(name: string, entries: Record<string, unknown>) {
    fs.writeFileSync(path.join(locales, name + '.json'), JSON.stringify(entries));
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'translation-check-'));
    locales = path.join(root, 'locales');
    fs.mkdirSync(path.join(locales, 'digit'), { recursive: true });
    fs.writeFileSync(path.join(root, 'a.ts'), "$t('%1')");
    write('nl', { '%1': 'Opslaan' });
    write('fr', {});
    write('machine-fr', { '%1': { original: 'Opslaan', translation: 'Enregistrer' } });
    resolve.mockResolvedValue({ '%1': 'Opslaan' });
});

afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
});

it('accepts inherited translations but requires a translation for a namespace override', async () => {
    expect(await translationsPrepared(resolve)).toBe(true);
    resolve.mockImplementation(async (_, __, namespace) => ({
        '%1': namespace === 'digit' ? 'Bewaren' : 'Opslaan',
    }));
    expect(await translationsPrepared(resolve)).toBe(false);
    write('digit/fr', { '%1': 'Sauvegarder' });
    expect(await translationsPrepared(resolve)).toBe(true);
});

it('detects outdated and missing machine translations without rewriting them', async () => {
    const outdated = { '%1': { original: 'Bewaren', translation: 'Enregistrer' } };
    write('machine-fr', outdated);
    expect(await translationsPrepared(resolve)).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(locales, 'machine-fr.json'), 'utf8'))).toEqual(outdated);
    write('machine-fr', {});
    expect(await translationsPrepared(resolve)).toBe(false);
});

it('detects a new literal even after all registered keys have been found', async () => {
    fs.writeFileSync(path.join(root, 'z.hbs'), '{{ $t "Annuleren" }}');
    expect(await translationsPrepared(resolve)).toBe(false);
});

it('detects unused and duplicate keys', async () => {
    write('nl', { '%1': 'Opslaan', '%2': 'Annuleren' });
    expect(await translationsPrepared(resolve)).toBe(false);
    fs.writeFileSync(path.join(root, 'b.vue'), "$t('%2')");
    write('nl', { '%1': 'Opslaan', '%2': 'Opslaan' });
    expect(await translationsPrepared(resolve)).toBe(false);
});
