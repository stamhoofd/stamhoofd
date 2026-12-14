import { Args, Flags } from '@oclif/core';
import { BaseCommand } from '../../base-command.js';
import { dryRunFlag } from '../../command-flags.js';
import { RunVerbosity } from '../../runtime/command-runner.js';
import * as prompts from '../../runtime/prompts.js';
import { getReleaseVersion } from '../../runtime/release-notes.js';
import {
    getNextReleaseVersion,
    releaseBumps,
    releaseVersion,
} from '../../runtime/release-version.js';

export default class ReleaseVersion extends BaseCommand {
    static override verbosity = RunVerbosity.Command;
    static summary = 'Give every public package the next version, then commit, tag and push it';
    static description =
        'Sets the next version in the root package.json and in every public workspace package, commits it as "v<version>", creates the matching tag and pushes both to the remote. Pushing the tag to origin starts the Release workflow, which publishes the packages to npm. Runs as part of "pnpm ship". Needs a clean Git branch or an empty colocated JJ working commit directly above the release bookmark.';
    static examples = [
        'stam release version',
        'stam release version minor',
        'stam release version 2.160.0',
        'stam release version patch --git-remote private',
        'stam release version minor --dry-run',
    ];

    static args = {
        version: Args.string({
            description:
                'patch, minor, major or an explicit major.minor.patch (prompts if omitted)',
        }),
    };

    static flags = {
        ...this.verbosityFlags(),
        'dry-run': dryRunFlag,
        'git-remote': Flags.string({
            description: 'Remote that receives the release commit and tag.',
            default: 'origin',
        }),
    };

    async run(): Promise<void> {
        const { args, flags, context } = await this.parseWithContext(ReleaseVersion);
        const current = await getReleaseVersion(context.rootDir);

        let bump = args.version;
        if (bump === undefined) {
            prompts.requireInteractive('Pass patch, minor, major or a version.');
            bump = await prompts.select({
                message: `Current version is ${current}. Which version do you release?`,
                choices: releaseBumps.map((value) => ({
                    value,
                    name: `${value} (${getNextReleaseVersion(current, value)})`,
                })),
            });
        }

        await releaseVersion({
            cwd: context.rootDir,
            version: getNextReleaseVersion(current, bump),
            remote: flags['git-remote'],
            dryRun: flags['dry-run'],
            verbosity: context.verbosity ?? RunVerbosity.Command,
        });
    }
}
