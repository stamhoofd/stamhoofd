import { RuleTester } from 'eslint';
import fs from 'node:fs';
import path from 'node:path';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { repositoryRoot } from '../src/ownership.js';
import approvedDependencies from '../src/rules/approved-dependencies.js';
import { getApprovedDependencies } from '../src/rules/helpers/approved-dependencies.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: tseslint.parser,
    },
});

const isolatedFile = path.join(import.meta.dirname, 'fixtures/isolated-package/src/Component.ts');
const otherFile = path.join(repositoryRoot, 'shared/structures/src/Group.ts');

ruleTester.run('approved-dependencies', approvedDependencies, {
    valid: [
        { filename: isolatedFile, code: `import { ref } from 'vue';` },
        { filename: isolatedFile, code: `import { Country } from '@stamhoofd/types/Country';` },
        { filename: isolatedFile, code: `import { test } from 'vitest';` },
        { filename: isolatedFile, code: `import { helper } from './helper.ts';` },
        { filename: isolatedFile, code: `import { helper } from '#helpers/helper.ts';` },
        { filename: isolatedFile, code: `import fs from 'node:fs';` },
        { filename: isolatedFile, code: `import 'virtual:vite-svg-2-webfont.css';` },
        // Packages without an approved list can import anything.
        { filename: otherFile, code: `import { Formatter } from '@stamhoofd/utility';` },
    ],
    invalid: [
        {
            filename: isolatedFile,
            code: `import { Formatter } from '@stamhoofd/utility';`,
            errors: [{ messageId: 'notApproved', data: { packageName: '@stamhoofd/utility', name: '@stamhoofd/isolated-package' } }],
        },
        {
            filename: isolatedFile,
            code: `export { Formatter } from '@stamhoofd/utility/Formatter';`,
            errors: [{ messageId: 'notApproved' }],
        },
        {
            filename: isolatedFile,
            code: `const module = await import('lodash');`,
            errors: [{ messageId: 'notApproved' }],
        },
    ],
});

const dependencyFields = ['dependencies', 'peerDependencies', 'optionalDependencies'];

const packageFiles = fs.globSync('{frontend,shared,backend,packages,tests,docs,.development}/**/package.json', {
    cwd: repositoryRoot,
    exclude: file => /(^|\/)(node_modules|dist|fixtures)(\/|$)/.test(String(file)),
}).map(file => path.join(repositoryRoot, file))
    .filter(file => getApprovedDependencies(JSON.parse(fs.readFileSync(file, 'utf8'))));

// The lint rule only sees imports; this also catches declared dependencies that are never imported.
describe('approved dependencies in package.json', () => {
    it('finds the packages with approved dependencies', () => {
        expect(packageFiles.length).toBeGreaterThan(0);
    });

    it.each(packageFiles.map(file => [path.relative(repositoryRoot, file), file]))('%s only declares approved dependencies', (_name, file) => {
        const packageJson = JSON.parse(fs.readFileSync(file, 'utf8'));
        const approved = getApprovedDependencies(packageJson);

        const runtime = dependencyFields.flatMap(field => Object.keys(packageJson[field] ?? {}));
        expect(runtime.filter(name => !approved.dependencies.includes(name))).toEqual([]);

        const dev = Object.keys(packageJson.devDependencies ?? {});
        expect(dev.filter(name => !approved.dependencies.includes(name) && !approved.devDependencies.includes(name))).toEqual([]);
    });
});
