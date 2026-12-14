import { RuleTester } from 'eslint';
import path from 'node:path';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import explicitExports from '../src/rules/explicit-exports.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: tseslint.parser,
    },
});

// Each fixture is a package with its own package.json.
const fixture = name => path.join(import.meta.dirname, 'fixtures/library', name);
const code = 'export {};';

ruleTester.run('explicit-exports', explicitExports, {
    valid: [
        { filename: fixture('explicit/src/index.ts'), code },
        // Reported once per entry point, not in every file of the package.
        { filename: fixture('wildcard/src/internal.ts'), code },
        { filename: fixture('no-exports/src/internal.ts'), code },
    ],
    invalid: [
        {
            filename: fixture('wildcard/src/index.ts'),
            code,
            errors: [{ messageId: 'wildcardExports', data: { pattern: './*.js' } }],
        },
        {
            filename: fixture('no-exports/src/index.ts'),
            code,
            errors: [{ messageId: 'missingExports' }],
        },
        // Without any entry point there is no single place to report it.
        {
            filename: fixture('only-wildcard/src/anything.ts'),
            code,
            errors: [{ messageId: 'wildcardExports', data: { pattern: './*' } }],
        },
    ],
});
