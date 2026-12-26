import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

const root = new URL('../../../../', import.meta.url);

function readJson(relativePath: string) {
    const text = readFileSync(new URL(relativePath, root), 'utf8');
    return relativePath.endsWith('.jsonc')
        ? ts.parseConfigFileTextToJson(relativePath, text).config
        : JSON.parse(text);
}

const typecheckPackages = [
    'shared/metabase',
    'shared/structures',
    'backend/shared/models',
    'packages/node/sql',
    'backend/shared/vies',
    'backend/app/api',
    'backend/app/redirecter',
    'backend/app/renderer',
    'backend/app/statistics-syncer',
    'backend/app/reservations',
];

const frontendPackages = readdirSync(new URL('frontend/shared/', root))
    .filter((name) => readJson(`frontend/shared/${name}/package.json`).scripts?.typecheck)
    .map((name) => `frontend/shared/${name}`);

const typecheckedFrontendPackages = ['app', 'shared'].flatMap((group) =>
    readdirSync(new URL(`frontend/${group}/`, root))
        .map((name) => `frontend/${group}/${name}`)
        .filter((directory) => existsSync(new URL(`${directory}/package.json`, root)))
        .filter((directory) => readJson(`${directory}/package.json`).scripts?.typecheck),
);

function readProjectFiles(relativePath: string) {
    const file = fileURLToPath(new URL(relativePath, root));
    return ts.parseJsonConfigFileContent(
        ts.readConfigFile(file, ts.sys.readFile).config,
        ts.sys,
        path.dirname(file),
        undefined,
        file,
        undefined,
        [{ extension: '.vue', isMixedContent: true, scriptKind: ts.ScriptKind.Deferred }],
    ).fileNames;
}

describe('check cache configuration', () => {
    describe('typecheck of the whole frontend', () => {
        it('checks every file of every frontend package', () => {
            const checked = new Set(readProjectFiles('frontend/tsconfig.typecheck.json'));
            const missing = typecheckedFrontendPackages
                .flatMap((directory) => readProjectFiles(`${directory}/tsconfig.json`))
                .filter((file) => !checked.has(file));

            expect(typecheckedFrontendPackages).toContain('frontend/shared/components');
            expect(missing).toEqual([]);
        });

        it('checks packages that may not use the app globals separately', () => {
            const { dependsOn } = readJson('turbo.jsonc').tasks['//#typecheck:frontend'];
            const globals = fileURLToPath(new URL('frontend/vue.d.ts', root));
            const withoutGlobals = typecheckedFrontendPackages
                .filter((name) => !readProjectFiles(`${name}/tsconfig.json`).includes(globals))
                .map((name) => `${readJson(`${name}/package.json`).name}#typecheck`);

            expect(withoutGlobals).toContain('@stamhoofd/ui#typecheck');
            expect(dependsOn).toEqual(expect.arrayContaining(withoutGlobals));
        });

        it('runs again when any frontend package changes', () => {
            const { dependsOn } = readJson('turbo.jsonc').tasks['//#typecheck:frontend'];
            const directories = new Map(
                ['app', 'shared'].flatMap((group) =>
                    readdirSync(new URL(`frontend/${group}/`, root))
                        .map((name) => `frontend/${group}/${name}`)
                        .filter((directory) =>
                            existsSync(new URL(`${directory}/package.json`, root)),
                        )
                        .map((directory) => [
                            readJson(`${directory}/package.json`).name as string,
                            directory,
                        ]),
                ),
            );
            const tracked = new Set<string>();
            const track = (name: string) => {
                const directory = directories.get(name);
                if (!directory || tracked.has(directory)) return;
                tracked.add(directory);
                const { dependencies, devDependencies } = readJson(`${directory}/package.json`);
                Object.keys({ ...dependencies, ...devDependencies }).forEach(track);
            };
            for (const task of dependsOn as string[]) {
                if (task.endsWith('#check-inputs')) track(task.split('#')[0]);
            }

            expect(typecheckedFrontendPackages.filter((name) => !tracked.has(name))).toEqual([]);
        });
    });

    it('caches the build of every shared package', () => {
        const { tasks } = readJson('turbo.jsonc');
        const uncached = [
            'shared',
            'backend/shared',
            'packages/common',
            'packages/node',
            'packages/browser',
        ]
            .flatMap((group) =>
                readdirSync(new URL(`${group}/`, root)).map(
                    (name) => `${group}/${name}/package.json`,
                ),
            )
            .filter((file) => existsSync(new URL(file, root)))
            .map((file) => readJson(file))
            .filter(({ name, scripts }) => scripts?.build && !tasks[`${name}#build`]?.cache)
            .map(({ name }) => name);

        expect(uncached).toEqual([]);
    });

    // Turbo adds the source of these packages to the hash of every task, so a change in one of them clears the whole cache.
    it('only depends on workspace packages in the root that root files import', () => {
        const { dependencies, devDependencies } = readJson('package.json');
        const workspacePackages = Object.entries({ ...dependencies, ...devDependencies })
            .filter(([, version]) => String(version).startsWith('workspace:'))
            .map(([name]) => name);

        expect(workspacePackages.sort()).toEqual([
            '@stamhoofd/types',
            'eslint-plugin-stamhoofd',
            'oxlint-plugin-stamhoofd',
        ]);
    });

    it('checks types in build:types when the build skips them', () => {
        const manifests = execFileSync('git', ['ls-files', '*package.json'], {
            cwd: fileURLToPath(root),
            encoding: 'utf8',
        });
        const unchecked = manifests
            .trim()
            .split('\n')
            .filter((file) => {
                const scripts = readJson(file).scripts;
                return scripts?.build?.includes('--noCheck') && !scripts['build:types'];
            });

        expect(unchecked).toEqual([]);
    });

    it.each(frontendPackages)(
        '%s caches incremental source-only checks without runtime builds',
        (packagePath) => {
            const { scripts } = readJson(`${packagePath}/package.json`);
            expect(scripts.typecheck).toBe(
                'vue-tsc --noEmit --incremental --tsBuildInfoFile .cache/typecheck.tsbuildinfo',
            );
            expect(scripts.lint).toBe('eslint --quiet');
            expect(scripts['lint:types']).toBe(
                'oxlint . --quiet --type-aware --threads 2 --config ../../oxlint.config.mts',
            );
            expect(scripts.build).toBeUndefined();
            expect(scripts['build:types']).toBeUndefined();
        },
    );

    it('keeps runtime CLI builds from regenerating dependency declarations', () => {
        expect(readJson('shared/cli/tsconfig.build.json').references ?? []).toEqual([]);
    });

    it('prepares declarations without runtime builds and fingerprints transitive source', () => {
        const { tasks, globalDependencies } = readJson('turbo.jsonc');

        expect(tasks['check-inputs']).toEqual({ dependsOn: ['^check-inputs'] });
        expect(tasks.typecheck).toEqual({
            dependsOn: ['build:types', 'check-inputs'],
            cache: true,
            outputs: ['.cache/typecheck*.tsbuildinfo'],
        });
        expect(tasks['build:types']).toEqual({
            dependsOn: ['^build:types'],
            outputs: ['dist-types/**', '.cache/types*.tsbuildinfo'],
        });
        expect(globalDependencies).toEqual(
            expect.arrayContaining([
                'tsconfig*.json',
                'frontend/tsconfig*.json',
                'frontend/*.d.ts',
                'backend/*.d.ts',
                'shared/*.d.ts',
            ]),
        );
    });

    it.each(typecheckPackages)(
        '%s checks production in build:types and tests without emitting',
        (packagePath) => {
            const { scripts } = readJson(`${packagePath}/package.json`);
            expect(scripts['build:types']).toMatch(/^tsc --project tsconfig.types.json/);
            expect(scripts.typecheck).toBe(
                'tsc --project tsconfig.test.json --noEmit --composite false --incremental --tsBuildInfoFile .cache/typecheck.tsbuildinfo',
            );
            expect(readJson(`${packagePath}/tsconfig.test.json`).references).toEqual([
                { path: './tsconfig.types.json' },
            ]);
        },
    );

    it('invalidates typed lint checks for dependency types, shared rules, and inherited configs', () => {
        const { tasks, globalDependencies } = readJson('turbo.jsonc');

        expect(tasks.lint).toEqual({
            inputs: ['$TURBO_DEFAULT$', '$TURBO_ROOT$/oxlint.config.mts'],
            dependsOn: [
                'build:types',
                'check-inputs',
                'eslint-plugin-stamhoofd#check-inputs',
                'oxlint-plugin-stamhoofd#check-inputs',
            ],
            cache: true,
            outputs: [],
            env: ['NODE_ENV'],
        });
        expect(globalDependencies).toEqual(
            expect.arrayContaining([
                'eslint.config.js',
                'frontend/eslint.config.js',
                'backend/eslint.config.js',
            ]),
        );
        expect(readJson('package.json').scripts.lint).toBe(
            'pnpm exec turbo run lint lint:types --continue=always',
        );
    });

    it('keeps root checks on direct Turbo entrypoints', () => {
        expect(readJson('package.json').scripts.typecheck).toBe(
            "pnpm exec turbo run typecheck typecheck:frontend --filter='!./frontend/**'",
        );
        expect(readJson('package.json').scripts.lint).toBe(
            'pnpm exec turbo run lint lint:types --continue=always',
        );
    });
});
