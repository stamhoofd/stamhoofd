// Forks run outside Vitest. Transform API sources with Vite (including legacy
// decorators), leaving shared packages on the managed test build.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { transformWithOxc } from 'vite';

const root = new URL('../backend/app/api/', import.meta.url).href;

/**
 * Resolve relative `.js` imports from the API to their TypeScript sources.
 * Leave package imports to Node so each checkout uses its own built dependencies.
 */
export function resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(root) && specifier.startsWith('.') && specifier.endsWith('.js')) {
        return next(specifier.slice(0, -3) + '.ts', context);
    }
    return next(specifier, context);
}

/** Transform API TypeScript with legacy decorator support before Node evaluates it. */
export async function load(url, context, next) {
    if (!url.startsWith(root) || !url.endsWith('.ts')) {
        return next(url, context);
    }
    const path = fileURLToPath(url);
    const { code } = await transformWithOxc(await readFile(path, 'utf8'), path, {
        decorator: { legacy: true },
    });
    return { format: 'module', source: code, shortCircuit: true };
}
