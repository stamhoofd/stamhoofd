import { RuleTester } from 'eslint';
import path from 'node:path';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import documentedPublicApi from '../src/rules/documented-public-api.js';
import { findUndocumented } from '../src/rules/helpers/documentation.js';

// The declarations live in fixtures/documentation/declarations.ts.
const fixture = name => path.join(import.meta.dirname, 'fixtures/documentation', name);
const find = file => findUndocumented(fixture(file)).map(({ name, member }) => member === undefined ? name : `${name}.${member}`);

describe('findUndocumented', () => {
    it('accepts documented names, enum members and names from a dependency', () => {
        expect(find('documented.ts')).toEqual([]);
    });

    it('reports undocumented names under the name callers see, and undocumented public members', () => {
        expect(find('undocumented.ts').sort()).toEqual([
            'PartlyDocumentedCounter.reset',
            'PartlyDocumentedOptions.timeout',
            'PartlyDocumentedResult.value',
            'UNDOCUMENTED_CONSTANT',
            'declaredHere',
            'run',
        ]);
    });

    it('leaves out what the entry point does not export', () => {
        expect(find('undocumented.ts')).not.toContain('internalHelper');
    });

    it('follows export *', () => {
        expect(find('everything.ts')).toContain('internalHelper');
    });
});

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: tseslint.parser,
    },
});

// package.json of the fixture exports `.`, which is index.ts.
ruleTester.run('documented-public-api', documentedPublicApi, {
    valid: [
        {
            filename: fixture('index.ts'),
            code: `export { documentedFunction, DOCUMENTED_CONSTANT } from './declarations.js';`,
        },
        // A file that package.json does not export is internal, and free to go undocumented.
        {
            filename: fixture('undocumented.ts'),
            code: `export { undocumentedFunction } from './declarations.js';`,
        },
    ],
    invalid: [
        {
            filename: fixture('index.ts'),
            code: `export { undocumentedFunction as run } from './declarations.js';\nexport type { PartlyDocumentedOptions } from './declarations.js';\nexport function declaredHere(): void {}`,
            errors: [
                { messageId: 'undocumented', data: { name: 'run' }, line: 1 },
                { messageId: 'undocumentedMember', data: { name: 'PartlyDocumentedOptions', member: 'timeout' }, line: 2 },
                { messageId: 'undocumented', data: { name: 'declaredHere' }, line: 3 },
            ],
        },
    ],
});
