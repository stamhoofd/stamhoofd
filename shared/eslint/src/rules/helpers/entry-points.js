import fs from 'node:fs';
import path from 'node:path';

// Directory → what the nearest package.json says about its entry points.
const cache = new Map();

/** The string targets an `exports` value can resolve to, whatever conditions it nests them in. */
function exportTargets(value) {
    if (typeof value === 'string') {
        return [value];
    }

    if (typeof value === 'object' && value !== null) {
        return Object.values(value).flatMap(exportTargets);
    }

    return [];
}

/** The source file a built target such as `./dist/index.js` was compiled from, or null. */
function findSource(directory, target) {
    const relative = target.replace(/^\.\//, '');

    if (!/\.(?:d\.[cm]?ts|[cm]?[jt]s)$/.test(relative)) {
        return null;
    }

    const name = relative.replace(/^dist(?:-types)?\//, '').replace(/\.(?:d\.[cm]?ts|[cm]?[jt]s)$/, '');

    return [`${name}.ts`, `src/${name}.ts`, `${name}.mts`, `src/${name}.mts`]
        .map(candidate => path.join(directory, candidate))
        .find(candidate => fs.existsSync(candidate)) ?? null;
}

function describe(directory, packageJson) {
    const { exports, main } = packageJson;
    const map = typeof exports === 'object' && exports !== null && Object.keys(exports).some(key => key.startsWith('.'))
        ? exports
        : { '.': exports ?? main };
    const targets = Object.entries(map).filter(([subpath]) => !subpath.includes('*')).flatMap(([, value]) => exportTargets(value));

    return {
        /** Whether package.json has an `exports` field at all. */
        hasExports: exports !== undefined,
        /** The keys of `exports` that hold a wildcard, such as `./*.js`. */
        wildcards: Object.keys(map).filter(subpath => subpath.includes('*')),
        /** The source files that `exports` points to: the entry points of the package. */
        entryPoints: [...new Set(targets.map(target => findSource(directory, target)).filter(file => file !== null))],
    };
}

/** What the package a file belongs to exports, or null outside a package. */
export function findPackageExports(filename) {
    const start = path.dirname(filename);
    const visited = [];
    let directory = start;
    let result = null;

    while (true) {
        if (cache.has(directory)) {
            result = cache.get(directory);
            break;
        }
        visited.push(directory);

        try {
            result = describe(directory, JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8')));
            break;
        } catch {
            // No (or invalid) package.json in this directory: keep walking up.
        }

        const parent = path.dirname(directory);
        if (parent === directory) {
            break;
        }
        directory = parent;
    }

    for (const seen of visited) {
        cache.set(seen, result);
    }

    return result;
}

/** Whether `exports` in package.json points to this file. */
export function isEntryPoint(filename) {
    return findPackageExports(filename)?.entryPoints.includes(filename) ?? false;
}
