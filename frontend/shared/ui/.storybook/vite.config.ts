import { buildConfig } from '@stamhoofd/vite-config';
import { FrontendApp } from '@stamhoofd/types/FrontendApp';
import type { PluginOption, UserConfig } from 'vite';

// Stories run on the static test environment, so Storybook works without a local development setup or services
const nodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = 'test';
const shared = await buildConfig({
    name: FrontendApp.WebApp,
    port: 0,
    frontendDir: new URL('../../..', import.meta.url).pathname,
});
if (nodeEnv === undefined) {
    delete process.env.NODE_ENV;
} else {
    process.env.NODE_ENV = nodeEnv;
}

function withoutDevLifecycle(plugins: PluginOption[] | undefined): PluginOption[] {
    return (plugins ?? []).filter(plugin => !(plugin && typeof plugin === 'object' && 'name' in plugin && plugin.name === 'stam-dev-lifecycle'));
}

export default {
    plugins: withoutDevLifecycle(shared.plugins),
    define: shared.define,
    css: shared.css,
    resolve: shared.resolve,
    publicDir: shared.publicDir,
} satisfies UserConfig;
