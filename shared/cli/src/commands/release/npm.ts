import { Flags } from '@oclif/core';
import { BaseCommand } from '../../base-command.js';
import { getProjectPath } from '../../context/project-path.js';
import { run, RunVerbosity } from '../../runtime/command-runner.js';
import { getReleaseVersion, getRepositorySlug } from '../../runtime/release-notes.js';
import { success } from '../../runtime/ux.js';

export default class ReleaseNpm extends BaseCommand {
    static summary = 'Rerun the Release workflow that publishes a version tag to npm';
    static description =
        'Pushing a version tag to origin publishes it to npm automatically. Use this when that run failed: it starts the Release workflow again for the tag. Packages whose version is already on npm are skipped. Needs the GitHub CLI (gh).';
    static examples = ['stam release npm', 'stam release npm --tag v2.160.0'];

    static flags = {
        tag: Flags.string({
            description: 'Version tag to publish. Defaults to v<root package.json version>.',
        }),
    };

    async run(): Promise<void> {
        const { flags } = await this.parse(ReleaseNpm);
        const cwd = getProjectPath();
        const tag = flags.tag ?? `v${await getReleaseVersion(cwd)}`;
        const repository = await getRepositorySlug(cwd);
        if (!repository) {
            throw new Error('Could not determine the GitHub repository from the origin remote.');
        }

        await run('gh', ['workflow', 'run', 'release.yml', '--repo', repository, '--ref', tag], {
            cwd,
            verbosity: RunVerbosity.Command,
        });
        success(
            `Started the Release workflow for ${tag}. Follow it with: gh run watch --repo ${repository}`,
        );
    }
}
