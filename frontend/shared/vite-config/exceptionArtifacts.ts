import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, realpathSync, statSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');

function repositorySource(source: string, mapPath: string) {
    const relative = path.relative(repositoryRoot, path.resolve(path.dirname(mapPath), source));
    if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return source;
    return relative.split(path.sep).join('/');
}

/** Resolve existing symlinks even when Vite has not created the output directory yet. */
function resolveOutputPath(directory: string): string {
    const parent = path.dirname(directory);
    if (parent === directory || lstatSync(directory, { throwIfNoEntry: false })) return realpathSync(directory);
    return path.join(resolveOutputPath(parent), path.basename(directory));
}

/**
 * Archive each emitted JS chunk and its matching debug-ID map outside distributable assets.
 * The browser gets only a module-local URL-to-ID index; source maps and original source
 * stay in `privateRoot`. `upload` sends those exact pairs from the release build machine.
 */
export function exceptionArtifacts(options: { privateRoot: string; release: string; upload?: boolean }): Plugin {
    const buildNonce = randomUUID();
    let privateDir: string;
    let publicDir: string;
    return {
        name: 'stam-private-exception-artifacts',
        apply: 'build',
        enforce: 'post',
        config: () => ({
            build: {
                sourcemap: 'hidden',
                rolldownOptions: { output: { sourcemapDebugIds: true, sourcemapPathTransform: repositorySource } },
            },
        }),
        configResolved(config) {
            if (!path.isAbsolute(options.privateRoot)) throw new Error('Invalid exception artifact configuration');
            const root = realpathSync(options.privateRoot);
            publicDir = resolveOutputPath(path.resolve(config.root, config.build.outDir));
            // Require an existing private root outside the repository and every published directory.
            for (const forbidden of [repositoryRoot, realpathSync(config.root), publicDir]) {
                if (root === forbidden || root.startsWith(path.join(forbidden, path.sep))) throw new Error('Exception artifacts require a private directory outside the build tree');
            }
            if ((statSync(root).mode & 0o077) !== 0) throw new Error('Exception artifact directory must be owner-only');
            privateDir = mkdtempSync(path.join(root, 'release-'));
        },
        augmentChunkHash: () => buildNonce,
        generateBundle: {
            order: 'post',
            handler(_, bundle) {
                const ids = new Map<string, string>();
                for (const item of Object.values(bundle)) {
                    if (item.type !== 'chunk') continue;
                    // Rolldown can emit empty or generated runtime chunks with no source mapping.
                    if (!item.map) continue;
                    const id = item.map.debugId;
                    if (!id || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid bundler debug ID for ' + item.fileName);
                    ids.set(item.fileName, id);
                    const map: Record<string, unknown> = JSON.parse(item.map.toString());
                    writeFileSync(path.join(privateDir, `${id}.js.map`), JSON.stringify({ ...map, file: `${id}.js`, debug_id: id }), { mode: 0o600 });
                    item.map = null;
                }
                if (!ids.size) throw new Error('No private JavaScript source maps');
                for (const chunk of Object.values(bundle)) {
                    if (chunk.type !== 'chunk') continue;
                    const file = chunk.fileName;
                    // Append only: the generated coordinates in the map stay unchanged. Only the
                    // lookup's module gets a table, with module-local bindings, not window state.
                    if (chunk.code.includes('__STAM_OWNED_EXCEPTION_ARTIFACT__')) {
                        const rows = Array.from(ids, ([name, id]) => [path.posix.relative(path.posix.dirname(file), name), id]);
                        chunk.code += `\nfunction __STAM_OWNED_EXCEPTION_ARTIFACT__(url){return (__STAM_OWNED_EXCEPTION_ARTIFACT__.index ??= new Map(${JSON.stringify(rows)}.map(([p,a])=>[new URL(p,import.meta.url).href,a]))).get(url)}\n`;
                    }
                    const id = ids.get(file);
                    if (!id) continue;
                    // The debugId comment has no trailing newline, and sentry-cli needs it on its own line.
                    writeFileSync(path.join(privateDir, `${id}.js`), chunk.code + `\n//# sourceMappingURL=${id}.js.map\n`, { mode: 0o600 });
                }
                for (const key of Object.keys(bundle)) if (key.endsWith('.map')) delete bundle[key];
            },
        },
        writeBundle() {
            // Also inspect copied public assets (outside Rollup's generated bundle).
            for (const entry of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
                if (entry.isSymbolicLink() || entry.name.endsWith('.map') || (entry.isFile() && /\.(?:m?js|css)$/.test(entry.name)
                    && /(?:\/\/[#@]|\/\*[#@])\s*sourceMappingURL\s*=/.test(readFileSync(path.join(entry.parentPath, entry.name), 'utf8')))) {
                    throw new Error('Public release output contains a source map, map reference or symbolic link');
                }
            }
            if (options.upload) {
                if (!process.env.SENTRY_URL || !options.release
                    || !process.env.SENTRY_ORG || !process.env.SENTRY_PROJECT || !process.env.SENTRY_AUTH_TOKEN) throw new Error('Missing private Errors upload settings');
                execFileSync('sentry-cli', ['sourcemaps', 'upload', '--release', options.release, '--validate', '--wait', privateDir], { stdio: 'ignore', timeout: 120_000 });
            }
        },
    };
}
