import stamhoofdEslint from 'eslint-plugin-stamhoofd';

// Global properties and globals that apps install. Components use hooks instead, so they work and can be tested
// without an app: useTranslate() from @stamhoofd/frontend-i18n and the hooks of @stamhoofd/web-environment.
const globalsMessage = 'Do not use app globals in @stamhoofd/ui: use useTranslate() from @stamhoofd/frontend-i18n/I18nController or a hook from @stamhoofd/web-environment/WebEnvironment.';

// Vue's own instance properties are fine in templates
const vueTemplateProperties = ['$slots', '$attrs', '$emit', '$event', '$props', '$refs'];

export default [
    ...stamhoofdEslint.configs.frontend,
    {
        // Components only use the runtime "dependencies" of this package. Which packages it may depend on at all is
        // listed in "stamhoofd.approvedDependencies" of package.json (stamhoofd/approved-dependencies).
        files: ['src/**/*.ts', 'src/**/*.vue'],
        ignores: ['src/**/*.test.ts', 'src/**/*.stories.ts'],
        rules: {
            'import/no-extraneous-dependencies': ['error', { devDependencies: false }],
        },
    },
    {
        files: ['src/**/*.ts', 'src/**/*.vue'],
        rules: {
            'vue/no-restricted-syntax': ['error', {
                selector: `Identifier[name=/^\\$|^STAMHOOFD$|^pluralText$/]:not(${vueTemplateProperties.map(name => `[name='${name}']`).join(', ')}):not(MemberExpression > Identifier.property)`,
                message: globalsMessage,
            }],
            'no-restricted-globals': ['error',
                ...['$t', '$getLanguage', '$getCountry', 'STAMHOOFD'].map(name => ({ name, message: globalsMessage })),
            ],
            'no-restricted-syntax': ['error', {
                selector: 'MemberExpression[property.name=\'globalProperties\']',
                message: globalsMessage,
            }],
        },
    },
];
