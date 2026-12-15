/**
 * Connects the comparison suite to Vitest's global setup phase.
 *
 * @module
 */

import { TestUtils } from '@stamhoofd/test-utils';

/** Loads the shared environment once before test workers import the library. */
export async function setup() {
    TestUtils.globalSetup();
};
