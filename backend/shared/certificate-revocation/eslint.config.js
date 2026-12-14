import stamhoofdEslint from 'eslint-plugin-stamhoofd';

export default [
    ...stamhoofdEslint.configs.shared,
    ...stamhoofdEslint.configs.library,
    {
        // Most tests assert through the `expectFailure` helper, which the rule cannot see into.
        files: ['tests/**/*.ts'],
        rules: {
            'vitest/expect-expect': ['warn', { assertFunctionNames: ['expect', 'expectFailure'] }],
        },
    },
];
