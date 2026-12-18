import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
        // Keep the machine config and MySQL mode of the developer's computer out of the tests.
        env: {
            XDG_CONFIG_HOME: '/nonexistent/stamhoofd-cli-tests',
            STAMHOOFD_MYSQL_MODE: '',
        },
        coverage: {
            provider: 'v8',
            include: ['src/**'],
            reporter: ['text', 'html', 'lcov'],
        },
    },
});
