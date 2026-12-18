import type { StorybookConfig } from '@storybook/vue3-vite';
import { fileURLToPath } from 'node:url';

const config: StorybookConfig = {
    framework: {
        name: '@storybook/vue3-vite',
        options: {
            docgen: 'vue-component-meta',
            builder: {
                viteConfigPath: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
            },
        },
    },
    stories: ['../src/**/*.mdx', '../src/**/*.stories.ts'],
    addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
    core: {
        disableTelemetry: true,
        // Keeps host validation on when Storybook listens on all interfaces (stam storybook --lan).
        // Requests to the IP addresses of this machine stay allowed.
        allowedHosts: ['localhost'],
    },
};

export default config;
