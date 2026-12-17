import stamhoofdEslint from 'eslint-plugin-stamhoofd';

export default [
    ...stamhoofdEslint.configs.frontend,
    {
        // Components only use the runtime "dependencies" of this package. Data, session, networking and
        // translations stay in the packages that use the design system, so they are devDependencies at most.
        files: ['src/**/*.ts', 'src/**/*.vue'],
        ignores: ['src/**/*.test.ts', 'src/**/*.stories.ts'],
        rules: {
            'import/no-extraneous-dependencies': ['error', { devDependencies: false }],
        },
    },
];
