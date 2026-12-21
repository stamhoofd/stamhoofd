/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue';
import path from 'path';
import { defineConfig } from 'vite';

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        vue(),
    ],
    test: {
        name: 'navigation-unit',
        watch: false,
        globals: true,
        root: import.meta.dirname,
        include: ['src/**/*.test.ts'],
        exclude: ['src/**/*.browser.test.ts'],
        coverage: {
            provider: 'v8',
            include: ['src/**'],
            reporter: ['text', 'html', 'lcov'],
        },
    },
    build: {
        minify: false,

        lib: { // tell the build process to treat this project as library
            entry: {
                index: path.resolve(__dirname, './index.ts'),
                KeyboardViewport: path.resolve(__dirname, './src/KeyboardViewport.ts'),
            },
            name: 'vue-app-navigation',
            fileName: (_, entryName) => `${entryName}.js`,
            formats: ['es'],
        },
        rollupOptions: {
            // make sure to externalize deps that shouldn't be bundled
            // into your library
            external: ['vue', '@opentelemetry/api', '@stamhoofd/common-errors'],
            output: {
                // Provide global variables to use in the UMD build
                // for externalized deps
                globals: {
                    vue: 'Vue',
                },
                assetFileNames: (assetInfo) => {
                    if (assetInfo.name?.endsWith('.css')) return 'main.css';
                    return assetInfo.name ?? '';
                },
            },
        },
    },
});
