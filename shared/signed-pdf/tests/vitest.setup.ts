/**
 * Installs a translation helper that expands placeholders in verification errors.
 * It must run before TestUtils installs its key-only fallback.
 *
 * @module
 */

import { TestUtils } from '@stamhoofd/test-utils';

const globalObject = globalThis as unknown as { $t?: unknown };

globalObject.$t = (key: string, replace?: Record<string, string | { toString(): string }>) => {
    let text = key;

    for (const name in replace) {
        text = text.replaceAll(`{${name}}`, replace[name].toString());
    }

    return text;
};

TestUtils.setup();
