/**
 * Initializes the shared Stamhoofd test environment once for the PDF signature suite.
 * Each test file installs its own translation helper separately.
 *
 * @module
 */

import { TestUtils } from '@stamhoofd/test-utils';

/** Loads the shared test environment before Vitest starts the signature tests. */
export async function setup() {
    TestUtils.globalSetup();
};
