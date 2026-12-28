import type { TestInfo } from '@playwright/test';
import { stripVTControlCharacters } from 'node:util';

/**
 * Saved as `failure.json`, next to `failure.png` with the whole screen of the phone. `.github/scripts/report-phone-tests.mjs` draws
 * the positions on the screenshot, so nobody needs a phone to see what is wrong.
 */
export type PhoneFailure = {
    message: string;
    /** Pixels of the screenshot for every 1 of the positions */
    pixelRatio: number;
    /** Null when the keyboard is closed */
    keyboardTop: number | null;
    /** The last measured positions */
    elements: { name: string; left: number; right: number; top: number; bottom: number }[];
};

/** Why the test failed, or null when it succeeded. */
export function getFailure({ status, expectedStatus, errors }: TestInfo): string | null {
    if (status === expectedStatus) {
        return null;
    }
    return stripVTControlCharacters(errors[0]?.message ?? `The test ${status}`);
}
