import FlakinessReporter from '@flakiness/vitest';
import { relative } from 'node:path';

// Vitest's --reporter flag accepts a module path but no reporter options.
export default class extends FlakinessReporter {
    constructor() {
        const pkg = relative(process.env.GITHUB_WORKSPACE ?? process.cwd(), process.cwd());
        super({
            flakinessProject: process.env.FLAKINESS_PROJECT,
            title: process.env.FLAKINESS_TITLE ?? pkg,
            duplicates: 'rename',
        });
    }
}
