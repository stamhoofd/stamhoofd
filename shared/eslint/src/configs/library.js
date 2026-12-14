const strictTyping = {
    '@typescript-eslint/explicit-function-return-type': ['error', { allowExpressions: true }],
    '@typescript-eslint/explicit-module-boundary-types': 'error',
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-unsafe-argument': 'error',
    '@typescript-eslint/no-unsafe-assignment': 'error',
    '@typescript-eslint/no-unsafe-call': 'error',
    '@typescript-eslint/no-unsafe-member-access': 'error',
    '@typescript-eslint/no-unsafe-return': 'error',
};

/** The rules a library adds on top of the `shared` or `backend` preset. See README.md. */
export default stamhoofdPlugin => [
    {
        // The base configuration turns the typing rules off for code built on untyped dependencies
        // and Vue templates. A library hands every `any` it lets through to its callers.
        files: ['**/*.ts'],
        plugins: { stamhoofd: stamhoofdPlugin },
        rules: {
            'stamhoofd/documented-public-api': 'error',
            'stamhoofd/explicit-entry-point': 'error',
            'stamhoofd/explicit-exports': 'error',
            ...strictTyping,
        },
    },
    {
        // Switched off again instead of excluded with `ignores`: Oxlint drops `ignores` when it
        // converts this preset.
        files: ['**/*.{test,spec}.ts', '**/{tests,__tests__}/**', '**/*.d.ts'],
        rules: Object.fromEntries(Object.keys(strictTyping).map(rule => [rule, 'off'])),
    },
];
