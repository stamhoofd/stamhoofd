import fs from 'fs';
import type { Plugin } from 'vite';

/**
 * A component that moved to @stamhoofd/ui keeps a deprecated re-export SFC at its old path (see the @stamhoofd/ui README).
 * The type checker uses that file, but Vite resolves the old path straight to the moved component: a re-export SFC would
 * register the moved component under its own HMR id, so edits to the moved component would no longer hot-reload.
 */
const reExportPattern = /^<script lang="ts">\s*\/\*\*[^*]*@deprecated[^*]*\*\/\s*import (\w+) from '(@stamhoofd\/ui\/[^']+\.vue)';\s*export default \1;\s*<\/script>\s*$/;

export function getMovedComponentSource(code: string): string | null {
    return reExportPattern.exec(code)?.[2] ?? null;
}

export function movedComponentPlugin(): Plugin {
    const cache = new Map<string, string | null>();

    function readMovedComponentSource(id: string): string | null {
        let source = cache.get(id);
        if (source === undefined) {
            source = !id.includes('/node_modules/') ? getMovedComponentSource(fs.readFileSync(id, 'utf8')) : null;
            cache.set(id, source);
        }
        return source;
    }

    return {
        name: 'stam-moved-component',
        enforce: 'pre',
        async resolveId(source, importer, options) {
            if (!source.endsWith('.vue')) {
                return null;
            }
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            if (!resolved || resolved.external || !resolved.id.endsWith('.vue')) {
                return resolved;
            }
            const movedSource = readMovedComponentSource(resolved.id);
            if (!movedSource) {
                return resolved;
            }
            return await this.resolve(movedSource, resolved.id, { ...options, skipSelf: true });
        },
    };
}
