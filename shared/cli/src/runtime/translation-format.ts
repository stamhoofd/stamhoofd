import { getProjectPath } from '../context/project-path.js';
import { RunVerbosity } from './command-runner.js';
import { format } from './monorepo-runner.js';
import { step } from './ux.js';

export async function withTranslationSourceFormatting(
    rewrite: (onSourceWrite: (file: string) => void) => Promise<void>,
): Promise<void> {
    const files = new Set<string>();
    await rewrite((file) => {
        files.add(file);
    });
    if (files.size === 0) return;

    await step('Format source files changed by translation', async () => {
        await format({ rootDir: getProjectPath() }, true, RunVerbosity.Quiet, [...files]);
    });
}
