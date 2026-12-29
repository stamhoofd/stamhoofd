import type { TestInfo } from '@playwright/test';
import { rm } from 'node:fs/promises';
import path from 'node:path';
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

/** Removes the failure of an earlier attempt, so the report does not have a test that passed in the end. */
export async function removeEarlierFailure({ retry, outputDir }: TestInfo) {
    if (retry > 0) {
        await rm(path.join(outputDir.replace(/-retry\d+$/, ''), 'failure.json'), { force: true });
    }
}

/** Why the test failed, or null when it succeeded. */
export function getFailure({ status, expectedStatus, errors }: TestInfo): string | null {
    if (status === expectedStatus) {
        return null;
    }
    return stripVTControlCharacters(errors[0]?.message ?? `The test ${status}`);
}
