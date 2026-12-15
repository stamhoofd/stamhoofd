import FlakinessReporter from '@flakiness/vitest';
import { join, relative, resolve } from 'node:path';

// Vitest's --reporter flag accepts a module path but no reporter options.
export default class extends FlakinessReporter {
    constructor() {
        const pkg = relative(resolve(import.meta.dirname, '../..'), process.cwd());
        super({
            flakinessProject: process.env.FLAKINESS_PROJECT,
            title: process.env.FLAKINESS_TITLE ?? pkg,
            outputFolder: process.env.RUNNER_TEMP
                ? join(process.env.RUNNER_TEMP, 'flakiness-vitest', pkg)
                : undefined,
        });
    }
}
