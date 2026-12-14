import { translateTypescriptFiles } from './translate-typescript-files.js';
import { translateVueFiles } from './translate-vue-files.js';

export interface ReplaceTextOptions {
    replaceChangesOnly?: boolean;
    doPrompt?: boolean;
    onSourceWrite?: (file: string) => void;
    dryRun?: boolean;
    commitsToCompare?: [string, string];
    attributeWhiteList?: Set<string>;
}

export interface ReplaceTextArgs {
    commits?: string[];
    changes?: boolean;
    attributes?: string[];
    dryRun?: boolean;
    prompt?: boolean;
    onSourceWrite?: (file: string) => void;
}

export class ReplaceText {
    private readonly options: ReplaceTextOptions;

    constructor(args: ReplaceTextArgs) {
        this.options = {
            replaceChangesOnly: args.changes ?? false,
            doPrompt: args.prompt ?? false,
            onSourceWrite: args.onSourceWrite,
            dryRun: args.dryRun ?? false,
            attributeWhiteList: args.attributes ? new Set(args.attributes) : undefined,
            commitsToCompare: this.getCommitsToCompare(args.commits),
        };
    }

    async start() {
        await translateVueFiles(this.options);
        await translateTypescriptFiles(this.options);
    }

    private getCommitsToCompare(commits: string[] | undefined): [string, string] | undefined {
        if (commits === undefined) {
            return undefined;
        }

        if (commits.length > 2) {
            throw new Error(`Received more than two commits to compare: ${commits.join(', ')}`);
        }

        return commits as [string, string];
    }
}
