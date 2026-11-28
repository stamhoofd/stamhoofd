import { Flags } from '@oclif/core';
import { setTimeout as sleep } from 'node:timers/promises';
import { BaseCommand } from '../../base-command.js';
import { getProjectPath } from '../../context/project-path.js';
import { run, RunVerbosity } from '../../runtime/command-runner.js';
import { getReleaseVersion } from '../../runtime/release-notes.js';
import { releaseWorkflow } from '../../runtime/release-version.js';
import { info, success } from '../../runtime/ux.js';

/** GitHub creates the run of a tag push or dispatch a few seconds later. */
const runLookup = { attempts: 12, intervalMs: 5000 };

export default class ReleaseNpm extends BaseCommand {
    static summary = 'Follow (or start) the Release workflow run that publishes a tag to npm';
    static description =
        'Pushing a version tag to origin starts the Release workflow, which publishes the tag to npm. This command follows that run and fails when the run fails; when the tag has no run, it starts one. With --rerun it always starts a new run, for example after a failed one; versions that are already on npm are skipped. Runs as part of "pnpm ship". Needs the GitHub CLI (gh).';
    static examples = [
        'stam release npm',
        'stam release npm --rerun',
        'stam release npm --tag v2.160.0',
    ];

    static flags = {
        tag: Flags.string({
            description: 'Version tag to publish. Defaults to v<root package.json version>.',
        }),
        rerun: Flags.boolean({
            description: 'Start a new run instead of following the existing one.',
            default: false,
        }),
    };

    async run(): Promise<void> {
        const { flags } = await this.parse(ReleaseNpm);
        const cwd = getProjectPath();
        const tag = flags.tag ?? `v${await getReleaseVersion(cwd)}`;
        const { repository, file } = releaseWorkflow;

        let runId = flags.rerun ? undefined : await waitForRun(tag);
        if (!runId) {
            const previous = await latestRunId(tag);
            await run('gh', ['workflow', 'run', file, '--repo', repository, '--ref', tag], {
                cwd,
                verbosity: RunVerbosity.Command,
            });
            runId = await waitForRun(tag, previous);
        }
        if (!runId) {
            throw new Error(`Could not find the Release workflow run for ${tag}.`);
        }

        info(`Following https://github.com/${repository}/actions/runs/${runId}`);
        await run('gh', ['run', 'watch', runId, '--repo', repository, '--exit-status'], {
            cwd,
            verbosity: RunVerbosity.Output,
        });
        success(`Published ${tag} to npm.`);
    }
}

/** The newest Release run for the tag, other than `previous`, once GitHub has created it. */
async function waitForRun(tag: string, previous?: string): Promise<string | undefined> {
    for (let attempt = 0; attempt < runLookup.attempts; attempt++) {
        const runId = await latestRunId(tag);
        if (runId && runId !== previous) {
            return runId;
        }
        await sleep(runLookup.intervalMs);
    }
    return undefined;
}

async function latestRunId(tag: string): Promise<string | undefined> {
    const { stdout } = await run(
        'gh',
        [
            'run',
            'list',
            '--repo',
            releaseWorkflow.repository,
            '--workflow',
            releaseWorkflow.file,
            '--branch',
            tag,
            '--limit',
            '1',
            '--json',
            'databaseId',
            '--jq',
            '.[0].databaseId // empty',
        ],
        { capture: true, verbosity: RunVerbosity.Quiet },
    );
    return stdout.trim() || undefined;
}
