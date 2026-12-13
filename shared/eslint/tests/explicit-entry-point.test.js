import { RuleTester } from 'eslint';
import path from 'node:path';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import explicitEntryPoint from '../src/rules/explicit-entry-point.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: tseslint.parser,
    },
});

// package.json of the fixture exports `.` (src/index.ts) and `./testing` (src/testing.ts).
const fixture = name => path.join(import.meta.dirname, 'fixtures/library/explicit/src', name);

ruleTester.run('explicit-entry-point', explicitEntryPoint, {
    valid: [
        {
            filename: fixture('index.ts'),
            code: `export { verify } from './verify.js';\nexport type { Policy } from './Policy.js';`,
        },
        // A file that package.json does not export is internal, and may re-export what it likes.
        {
            filename: fixture('internal.ts'),
            code: `export * from './verify.js';`,
        },
    ],
    invalid: [
        {
            filename: fixture('index.ts'),
            code: `export * from './verify.js';`,
            errors: [{ messageId: 'exportAll', data: { source: './verify.js' } }],
        },
        {
            filename: fixture('index.ts'),
            code: `export * as verify from './verify.js';`,
            errors: [{ messageId: 'exportAll', data: { source: './verify.js' } }],
        },
        // Every entry point counts, not only the main one.
        {
            filename: fixture('testing.ts'),
            code: `export * from './verify.js';`,
            errors: [{ messageId: 'exportAll', data: { source: './verify.js' } }],
        },
    ],
});
