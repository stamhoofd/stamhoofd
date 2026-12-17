import { expect, test } from 'vitest';

// Vite lists the files at build time, so this also works in browser mode
const componentFiles = Object.keys(import.meta.glob('./**/*.vue'));

test('finds the components of the library', () => {
    expect(componentFiles.length).toBeGreaterThan(0);
});

test('every component file name starts with ST', () => {
    const withoutPrefix = componentFiles.filter(file => !/^ST[A-Z]/.test(file.split('/').pop()!));
    expect(withoutPrefix).toEqual([]);
});
