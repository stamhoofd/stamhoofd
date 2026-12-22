import type { ExceptionDeployment } from '@stamhoofd/common-errors';
import iconConfig from '@stamhoofd/assets/images/icons/icons.font.js';
import { devLifecyclePlugin } from '@stamhoofd/node-dev-tools/vite';
import { FrontendApp } from '@stamhoofd/types/FrontendApp';
import type { FrontendEnvironment } from '@stamhoofd/types/Environment';
import vue from '@vitejs/plugin-vue';
import { playwright } from '@vitest/browser-playwright';
import fs from 'fs';
import path, { resolve } from 'path';
import postcssDiscardDulicates from 'postcss-discard-duplicates';
import viteSvgToWebfont from 'vite-svg-2-webfont';
import type { ViteUserConfig } from 'vitest/config';
import emptyLocalesPlugin from './emptyLocalesPlugin.ts';
import { exceptionArtifacts } from './exceptionArtifacts.ts';
import svgNamespacePlugin from './svgNamespacePlugin.ts';
import { movedComponentPlugin } from './movedComponentPlugin.ts';
import { reducedMotionPlugin } from './reducedMotionPlugin.ts';
import { getVendorChunkName } from './vendorChunkName.ts';

// https://vitejs.dev/config/
export async function buildConfig(options: { name: FrontendApp.WebApp | FrontendApp.Webshop | FrontendApp.Calculator; webExceptionDelivery?: boolean; port: number; clientFiles?: string[]; frontendDir: string }): Promise<ViteUserConfig> {
    if (process.env.NODE_ENV === 'production') {
        console.log('Building for production...');
    }

    const isPlaywrightBuild = process.env.STAMHOOFD_ENV === 'playwright';

    // Build env
    const use_env: Record<string, string> = {};
    let loadedEnv: FrontendEnvironment | undefined = undefined;

    if (!isPlaywrightBuild) {
        if (process.env.NODE_ENV && process.env.NODE_ENV === 'test') {
        // Force load the cjs version of test-utils because the esm version gives issues with the json environment
            const builder = await import('@stamhoofd/test-utils');
            builder.TestUtils.loadEnvironment();
            loadedEnv = STAMHOOFD;
        } else if (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') {
            if (!process.env.STAM_DEV_SESSION || process.env.STAM_DEV_VERBOSE === '1') console.log('Building env for development...', process.env.NODE_ENV);
            const builder = await import('@stamhoofd/cli');
            const builtEnv = await builder.buildDevelopmentEnvironment(process.env.STAMHOOFD_ENV ?? '', {
                frontend: options.name,
            });
            if (!process.env.STAM_DEV_SESSION || process.env.STAM_DEV_VERBOSE === '1') console.log('Built env for development.', process.env.NODE_ENV);

            loadedEnv = builtEnv;
        } else if (process.env.LOAD_ENV) {
        // Load this in the environment
            const decode = JSON.parse(process.env.LOAD_ENV);

            // We restringify to make sure encoding is minified
            loadedEnv = decode;
        } else if (process.env.ENV_FILE) {
        // Reading environment from a JSON env file (JSON is needed)
            const file = path.resolve(process.env.ENV_FILE);

            // Load this in the environment
            const contents = fs.readFileSync(file, { encoding: 'utf-8' });
            const decode = JSON.parse(contents);
            loadedEnv = decode;
        }

        if (!loadedEnv) {
            throw new Error('Failed to load environment variables');
        }

        // Validation
        if (!loadedEnv.userMode || !loadedEnv.translationNamespace) {
            console.error('Invalid environement:', loadedEnv);
            throw new Error('Invalid environement: missing some variables');
        }

        // use runtimeValue, because cache can be optimized if webpack knows which cache to get
        use_env['STAMHOOFD'] = JSON.stringify(loadedEnv);

        // use runtimeValue, because cache can be optimized if webpack knows which cache to get
        use_env['process.env.NODE_ENV'] = JSON.stringify(loadedEnv.environment);
    }

    const frontendDir = options.frontendDir;
    const deployment = options.webExceptionDelivery && process.env.NODE_ENV === 'production'
        && !isPlaywrightBuild && process.env.STAM_ERRORS_ENABLED === '1'
        && process.env.STAM_ERRORS_DSN && process.env.STAM_ERRORS_BRAND
        && process.env.STAM_ERRORS_RELEASE && process.env.STAM_ERRORS_ENVIRONMENT
        ? {
            browserOrigin: process.env.STAM_ERRORS_BROWSER_ORIGIN,
            dsn: process.env.STAM_ERRORS_DSN,
            brand: process.env.STAM_ERRORS_BRAND,
            environment: process.env.STAM_ERRORS_ENVIRONMENT,
            release: process.env.STAM_ERRORS_RELEASE,
            service: options.name,
        } satisfies ExceptionDeployment
        : null;
    use_env.__STAM_ERRORS_DEPLOYMENT__ = JSON.stringify(deployment);
    const privateRoot = process.env.STAM_ERRORS_MAP_DIR;
    const upload = process.env.STAM_ERRORS_UPLOAD === '1';
    if (options.webExceptionDelivery && upload && (!deployment || !privateRoot)) {
        throw new Error('Exception source map upload requires deployment identity and a private map directory');
    }

    return {
        mode: process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test' ? 'development' : 'production',
        logLevel: 'warn', // Options are 'info', 'warn', 'error', and 'silent'
        resolve: {
            dedupe: [
                // Linked packages can resolve dependencies from their local node_modules folder.
                // this can cause type issues because multiple versions of the same package are loaded
                '@stamhoofd/common-encoding',
                '@stamhoofd/common-errors',
                '@stamhoofd/node-database',
            ],
        },
        plugins: [
            deployment && privateRoot ? exceptionArtifacts({ privateRoot, release: deployment.release, upload }) : null,
            options.name === FrontendApp.WebApp ? devLifecyclePlugin('dashboard') : options.name === FrontendApp.Webshop ? devLifecyclePlugin('webshop') : null,
            viteSvgToWebfont({
                ...iconConfig,
                context: resolve(frontendDir, './shared/assets/images/icons/'),
                cssTemplate: resolve(frontendDir, './shared/assets/images/icons/iconCss.hbs'),
                moduleId: options.name === FrontendApp.Calculator ? 'vite-svg-2-webfont.css?inline' : 'vite-svg-2-webfont.css',
            }),
            svgNamespacePlugin({
                namespace: loadedEnv?.ILLUSTRATIONS_NAMESPACE ?? '',
                colors: loadedEnv?.ILLUSTRATIONS_COLORS,
            }),
            options.name === FrontendApp.Calculator ? emptyLocalesPlugin() : null,
            movedComponentPlugin(),
            isPlaywrightBuild ? reducedMotionPlugin() : null,
            vue({
                template: {
                    compilerOptions: {
                        comments: false,
                    },
                },
                features: {
                    customElement: options.name === FrontendApp.Calculator, // Only enable custom elements for the calculator
                },
            }),
        ] as any,
        define: isPlaywrightBuild ? undefined : use_env,
        server: process.env.NODE_ENV !== 'production' && !isPlaywrightBuild
            ? {
                    host: '127.0.0.1',
                    port: loadedEnv?.PORT ?? options.port,
                    strictPort: true,
                    allowedHosts: ['.stamhoofd'],
                    warmup: {
                        clientFiles: [
                            ...(options?.clientFiles ?? []),
                            // '.main/.ts',
                        ],
                    },
                }
            : undefined,
        preview: process.env.NODE_ENV !== 'production' && !isPlaywrightBuild
            ? {
                    host: '127.0.0.1',
                    port: loadedEnv?.PORT ?? options.port,
                    strictPort: true,
                    allowedHosts: ['.stamhoofd'],
                }
            : undefined,
        build: process.env.NODE_ENV !== 'production' && !isPlaywrightBuild
            ? {
                    sourcemap: 'inline',
                    rollupOptions: {
                        treeshake: true,
                        output: {
                            manualChunks: getVendorChunkName,
                        },
                    },
                    cssCodeSplit: false,
                }
            : (options.name === FrontendApp.Calculator
                    ? {
                            lib: {
                                name: 'StamhoofdCalculator',
                                fileName: 'calculator',
                                entry: './src/index.ts',
                                formats: ['es'],
                            },
                            rollupOptions: {
                                treeshake: true,
                                output: {
                                    codeSplitting: false,
                                },
                            },
                        }
                    : {
                            sourcemap: !options.webExceptionDelivery || isPlaywrightBuild,
                            cssCodeSplit: false,
                            outDir: isPlaywrightBuild ? 'dist-playwright' : undefined,
                            rollupOptions: {
                                output: {
                                    manualChunks: getVendorChunkName,
                                },
                            },
                        }),
        publicDir: resolve(frontendDir, './public'),
        test: {
            watch: false,
            globals: true,
            setupFiles: ['vitest-browser-vue', resolve(frontendDir, './tests/vitest.setup.ts')],
            browser: {
                // Worktrees can share an offset. Let Vite try the next port in that case.
                api: {
                    port: Number(process.env.STAMHOOFD_BROWSER_TEST_PORT) || 63315,
                    strictPort: false,
                },
                provider: playwright({
                    actionTimeout: 5_000,
                }),
                enabled: true,
                headless: true,
                // at least one instance is required
                instances: [
                    { browser: 'chromium' },
                ],
            },
        },
        optimizeDeps: {
            exclude: ['fsevents', '@stamhoofd/*'],
        },
        css: {
            postcss: {
                plugins: [
                    postcssDiscardDulicates,
                ],
            },
            preprocessorOptions: {
                scss: {
                    // color-functions: deprecated some aliasses. Easy to fix later.
                    silenceDeprecations: ['color-functions', 'slash-div'],
                },
            },
        },
    };
}
