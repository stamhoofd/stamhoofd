import { readFileSync } from 'node:fs';
import { TestUtils } from '@stamhoofd/test-utils';

// Resolve generated keys to Dutch before substituting limits, so tests can assert what a member reads.
const nl = JSON.parse(
    readFileSync(new URL('../../locales/src/nl.json', import.meta.url), 'utf8'),
) as Record<string, string>;
const globalObject = globalThis as unknown as { $t?: unknown };

globalObject.$t = (key: string, replace?: Record<string, string | { toString(): string }>) => {
    let text = nl[key] ?? key;

    for (const name in replace) {
        text = text.replaceAll(`{${name}}`, replace[name].toString());
    }

    return text;
};

TestUtils.setup();
