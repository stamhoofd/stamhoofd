import fs from 'node:fs';
import path from 'node:path';

/**
 * Packages that must stay isolated list the packages they may depend on in their package.json:
 *
 *     "stamhoofd": { "approvedDependencies": ["vue"], "approvedDevDependencies": ["vitest"] }
 *
 * Adding a package to these lists needs approval in review.
 */
export function getApprovedDependencies(packageJson) {
    const config = packageJson.stamhoofd;
    if (!config?.approvedDependencies) {
        return null;
    }
    return {
        dependencies: config.approvedDependencies,
        devDependencies: config.approvedDevDependencies ?? [],
    };
}

const packageJsonPaths = new Map();
const packageJsonContents = new Map();

function findPackageJsonPath(directory) {
    if (packageJsonPaths.has(directory)) {
        return packageJsonPaths.get(directory);
    }
    const file = path.join(directory, 'package.json');
    const parent = path.dirname(directory);
    const result = fs.existsSync(file) ? file : (parent === directory ? null : findPackageJsonPath(parent));
    packageJsonPaths.set(directory, result);
    return result;
}

/**
 * The package.json of the package that contains this file, or null.
 * Re-reads the file when it changed, for long-running ESLint processes such as editors.
 */
export function findPackageJson(filename) {
    const file = findPackageJsonPath(path.dirname(filename));
    if (!file) {
        return null;
    }
    const { mtimeMs } = fs.statSync(file);
    const cached = packageJsonContents.get(file);
    if (cached?.mtimeMs === mtimeMs) {
        return cached.packageJson;
    }
    const packageJson = JSON.parse(fs.readFileSync(file, 'utf8'));
    packageJsonContents.set(file, { mtimeMs, packageJson });
    return packageJson;
}
