import stamhoofdEslint from 'eslint-plugin-stamhoofd';

export default [
    ...stamhoofdEslint.configs.shared,
    {
        // This package runs in the browser as well as in the backend, so nothing here may reach for a
        // Node built-in or for anything but Web Crypto.
        files: ['src/**/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: ['node:*', 'fs', 'path', 'crypto', 'buffer', 'stream'],
                            message:
                                'This package also runs in the browser. Use Web Crypto and plain bytes instead.',
                        },
                    ],
                },
            ],
        },
    },
];
