import stamhoofdEslint from 'eslint-plugin-stamhoofd';

export default [
    ...stamhoofdEslint.configs.frontend,
    {
        files: ['src/**/*.ts'],
        ignores: ['src/**/*.test.ts'],
        rules: {
            'import/no-extraneous-dependencies': ['error', { devDependencies: false }],
        },
    },
];
