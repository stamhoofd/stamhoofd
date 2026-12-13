/** The rules a library adds on top of the `shared` or `backend` preset. See README.md. */
export default stamhoofdPlugin => [
    {
        files: ['**/*.ts'],
        plugins: { stamhoofd: stamhoofdPlugin },
        rules: {
            'stamhoofd/documented-public-api': 'error',
            'stamhoofd/explicit-entry-point': 'error',
            'stamhoofd/explicit-exports': 'error',
        },
    },
];
