'use strict';
import eslint from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import importPlugin from 'eslint-plugin-import';
import jsdoc from 'eslint-plugin-jsdoc';
import tsdoc from 'eslint-plugin-tsdoc';
import tseslint from 'typescript-eslint';

// Configs
import vitest from '@vitest/eslint-plugin';
import regexpPlugin from 'eslint-plugin-regexp';
import securityPlugin from 'eslint-plugin-security';
import secureCodingPlugin from 'eslint-plugin-secure-coding';
import nodeSecurityPlugin from 'eslint-plugin-node-security';
import noUnsanitizedPlugin from 'eslint-plugin-no-unsanitized';
import unicornPlugin from 'eslint-plugin-unicorn';
import defaultRules from './configs/default.js';
import frontend from './configs/frontend.js';
import node from './configs/node.js';
import typescript from './configs/typescript.js';
import asyncComponentWithProperties from './rules/async-component-with-properties.js';
import asyncRouteComponents from './rules/async-route-components.js';
import hrOnOwnLine from './rules/hr-on-own-line.js';
import noMultilineT from './rules/no-multiline-t.js';
import noPackageSelfImport from './rules/no-package-self-import.js';
import noTRouteUrl from './rules/no-t-route-url.js';
import preferDefineRoute from './rules/prefer-define-route.js';
import standalonePackageImports from './rules/standalone-package-imports.js';
import { eslintOwnership } from './ownership.js';

const rules = {
    'async-component-with-properties': asyncComponentWithProperties,
    'async-route-components': asyncRouteComponents,
    'hr-on-own-line': hrOnOwnLine,
    'no-multiline-t': noMultilineT,
    'no-package-self-import': noPackageSelfImport,
    'no-t-route-url': noTRouteUrl,
    'prefer-define-route': preferDefineRoute,
    'standalone-package-imports': standalonePackageImports,
};
const stamhoofdPlugin = {
    rules,
};

const overviewTag = { mustExist: true, initialCommentsOnly: true, preventDuplicates: true };

const baseRules = [
    eslintOwnership,
    ...defaultRules,
    regexpPlugin.configs.recommended,
    securityPlugin.configs.recommended,
    secureCodingPlugin.configs.recommended,
    nodeSecurityPlugin.configs.recommended,
    noUnsanitizedPlugin.configs.recommended,
    {
        plugins: {
            unicorn: unicornPlugin,
        },
        rules: {
            'unicorn/no-unsafe-json-serialization': 'error',
        },
    },
    {
        settings: {
            'import/parsers': {
                '@typescript-eslint/parser': ['.ts', '.tsx'],
                'vue-eslint-parser': ['.vue'],
            },
            'import/resolver': {
                typescript: {
                    bun: false,
                },
            },
        },
    },
    eslint.configs.recommended,
    {
        rules: {
            'preserve-caught-error': 'warn',
            'no-useless-assignment': 'warn',
        },
    },
    ...tseslint.configs.recommendedTypeChecked.map(config => ({
        ...config,
        files: ['*.ts', '**/*.ts', '*.vue', '**/*.vue'], // We use TS config only for TS files
    })),
    {
        files: ['*.ts', '**/*.ts', '*.vue', '**/*.vue'],
        languageOptions: {
            sourceType: 'module',
            parser: tseslint.parser,
            parserOptions: {
                projectService: true,
            },
        },
        ...typescript,
    },
    {
        plugins: {
            import: importPlugin,
        },
        rules: {
            'import/no-cycle': ['warn', { maxDepth: 100, ignoreExternal: false }],
            'import/no-extraneous-dependencies': ['error'],
            'import/no-relative-packages': 'error',
        },
    },
    {
        plugins: {
            stamhoofd: stamhoofdPlugin,
        },
        rules: {
            // Importing a package's own name from inside that package resolves through its
            // "exports" (the built dist for some packages), which duplicates modules and
            // breaks tsc project references. Use a relative or '#' subpath import instead.
            'stamhoofd/no-package-self-import': 'error',
            // Libraries in /packages are standalone and published, so they can only depend on each other.
            'stamhoofd/standalone-package-imports': 'error',
        },
    },

    stylistic.configs.customize({
        // the following options are the default values
        indent: 4,
        quotes: 'single',
        semi: true,
        jsx: false,
        severity: 'warn',
        braceStyle: '1tbs',
    }),
    {
        rules: {
            // Conflicts with indent on TypeScript unions: eslint-stylistic/eslint-stylistic#676.
            '@stylistic/indent-binary-ops': 'off',
            '@stylistic/quotes': ['warn', 'single', { allowTemplateLiterals: 'avoidEscape', avoidEscape: true }],
        },
    },
    {
        plugins: {
            stamhoofd: stamhoofdPlugin,
        },
        rules: {
            'stamhoofd/no-multiline-t': 'warn',
        },
    },
    {
        // Make sure we disable TypeScript eslint rules that are not compatible with JavaScript files
        files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
        ...tseslint.configs.disableTypeChecked,
    },
    {
        files: ['**/*.cjs'],
        languageOptions: {
            sourceType: 'commonjs',
        },
    },
    {
        files: ['tests/**', '**/*.test.js', '**/*.test.ts'],
        plugins: { vitest },
        rules: {
            ...vitest.configs.recommended.rules,
            'vitest/no-conditional-expect': 'warn',
            'vitest/expect-expect': 'warn',
            'vitest/valid-expect': ['warn', { maxArgs: 2 }], // Allow to pass a message by variable
        },
    },

    {
        ignores: ['**/dist/', '**/dist-*/', '**/ios/*', '**/android/*'],
    },

    {
        // https://github.com/vitest-dev/vitest/issues/4543#issuecomment-1824628142
        files: ['**/*.test.js', '**/*.test.ts'],
        rules: {
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
        },
    },
];

export default {
    rules,
    configs: {
        base: baseRules,
        library: [
            {
                files: ['**/*.ts'],
                plugins: { jsdoc, tsdoc },
                rules: {
                    'tsdoc/syntax': 'error',
                    'jsdoc/require-file-overview': ['error', {
                        tags: { module: overviewTag },
                    }],
                    'jsdoc/require-description': ['error', { contexts: ['any'] }],
                    'jsdoc/check-param-names': 'error',
                    'jsdoc/no-types': 'error',
                    'jsdoc/no-blank-blocks': 'error',
                    'jsdoc/require-jsdoc': ['error', {
                        require: { FunctionDeclaration: false },
                        enableFixer: false,
                        contexts: [
                            'ExportNamedDeclaration[declaration]',
                            'ExportDefaultDeclaration',
                            'ExportNamedDeclaration > ClassDeclaration > ClassBody > :matches(MethodDefinition, PropertyDefinition):not([accessibility="private"]):not([key.type="PrivateIdentifier"])',
                            'ExportNamedDeclaration > TSInterfaceDeclaration > TSInterfaceBody > *',
                            'ExportNamedDeclaration > TSTypeAliasDeclaration > TSTypeLiteral > *',
                        ],
                    }],
                },
            },
            {
                files: ['index.ts', 'src/index.ts'],
                rules: {
                    'jsdoc/require-file-overview': ['error', {
                        tags: { packageDocumentation: overviewTag },
                    }],
                },
            },
            {
                files: ['src/**/*.ts', 'index.ts'],
                rules: {
                    '@typescript-eslint/explicit-function-return-type': 'error',
                    '@typescript-eslint/explicit-module-boundary-types': 'error',
                    '@typescript-eslint/no-explicit-any': 'error',
                    '@typescript-eslint/no-unsafe-argument': 'error',
                    '@typescript-eslint/no-unsafe-assignment': 'error',
                    '@typescript-eslint/no-unsafe-call': 'error',
                    '@typescript-eslint/no-unsafe-member-access': 'error',
                    '@typescript-eslint/no-unsafe-return': 'error',
                },
            },
            {
                files: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**/*.ts'],
                rules: {
                    'jsdoc/require-jsdoc': 'off',
                    '@typescript-eslint/explicit-function-return-type': 'off',
                    '@typescript-eslint/explicit-module-boundary-types': 'off',
                    '@typescript-eslint/no-unsafe-argument': 'off',
                    '@typescript-eslint/no-unsafe-assignment': 'off',
                    '@typescript-eslint/no-unsafe-member-access': 'off',
                    '@typescript-eslint/no-explicit-any': 'error',
                    '@typescript-eslint/no-unsafe-call': 'error',
                    '@typescript-eslint/no-unsafe-return': 'error',
                },
            },
        ],
        frontend: [
            ...baseRules,
            ...frontend,
            {
                plugins: {
                    stamhoofd: stamhoofdPlugin,
                },
                rules: {
                    'stamhoofd/async-component-with-properties': ['error', {
                        allow: [
                            // Add all components that should work if internet breaks, such as error messages, toasts...
                            // Also add all overlays, because animations are broken for async display of overlays (tooltips etc)
                            'App',
                            'AuthenticatedView',
                            'CenteredMessageView',
                            'ContextProvider',
                            'CoverImageContainer',
                            'ModalStackComponent',
                            'NavigationController',
                            'PromiseView',
                            'SplitViewController',
                            'TabBarController',
                            'ToastView',
                            'Tooltip',
                            'CustomHooksContainer',
                            'ContextNavigationBar',
                            'OrganizationSwitcher',
                            'AccountSwitcher',
                            'NotificationsButton',
                            'LoadingView',
                            'ColumnSelectorContextMenu',
                            'ColumnSortingContextMenu',
                            'TableActionsContextMenu',
                            'GeneralContextMenuView',
                            'ImportErrorView',
                            'BoxedController',
                        ],
                    }],
                    'stamhoofd/async-route-components': 'error',
                    // TODO: change to 'error' once the existing violations are fixed.
                    'stamhoofd/hr-on-own-line': 'warn',
                    'stamhoofd/no-t-route-url': 'error',
                    'stamhoofd/prefer-define-route': 'warn',
                    // TODO: restore to 'error' once the existing dependency cycles are resolved.
                    'import/no-cycle': ['warn', { maxDepth: 100, ignoreExternal: false, allowUnsafeDynamicCyclicDependency: true }],
                    // Disallow importing from barrel files (index files that only re-export).
                    // Import directly from the source module instead, e.g. '#components/Foo.js'
                    // or '@stamhoofd/package-name/components/Bar' rather than a barrel.
                    'no-restricted-imports': ['error', {
                        // Bare package-root imports that resolve to a barrel index.ts.
                        // These packages expose subpath imports (e.g. '@stamhoofd/components/components/Foo'),
                        // which should be used instead of the barrel root.
                        paths: [
                            '@stamhoofd/components',
                            '@stamhoofd/frontend-excel-export',
                            '@stamhoofd/frontend-i18n',
                            '@stamhoofd/frontend-pdf-builder',
                            '@stamhoofd/networking',
                        ].map(name => ({
                            name,
                            message: 'Do not import from the barrel root. Import directly from the source module instead, e.g. \'' + name + '/organizations/Foo.vue\'.',
                        })),
                        // Explicit imports of an index file (e.g. '../models/index.js').
                        patterns: [{
                            regex: '(^|/)index(\\.(js|ts))?$',
                            message: 'Do not import from barrel files (index files). Import directly from the source module instead.',
                        }],
                    }],
                },
            },
            {
                files: ['**/*.test.js', '**/*.test.ts'],
                rules: {
                    'stamhoofd/async-component-with-properties': 'off',
                    'stamhoofd/async-route-components': 'off',
                },
            },
        ],
        backend: [
            ...baseRules,
            ...node,
            {
                files: ['**/src/**/*.{js,mjs,cjs,ts,mts,cts}', '**/migrations.{js,mjs,cjs,ts,mts,cts}'],
                rules: {
                    'no-restricted-globals': ['error', {
                        globals: [{
                            name: 'console',
                            message: 'See contributing/observability.md for backend logging guidance.',
                        }],
                        checkGlobalObject: true,
                        globalObjects: ['global'],
                    }],
                },
            },
            {
                files: ['**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}', '**/{tests,__tests__,fixtures,__fixtures__}/**'],
                rules: { 'no-restricted-globals': 'off' },
            },
        ],
        shared: [
            ...baseRules,
            ...node,
        ],
    },
};
