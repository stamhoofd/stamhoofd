import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['src/**/*.test.ts'], // only match TypeScript sources, so compiled copies in dist are never picked up
        watch: false,
        root: import.meta.dirname,
    },
});
