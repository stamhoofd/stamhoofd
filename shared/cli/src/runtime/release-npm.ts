import { setTimeout as sleep } from 'node:timers/promises';
import { run, RunVerbosity } from './command-runner.js';
import { findLatestReleaseRun, inspectNpmRun } from './release-services.js';
import { releaseWorkflow } from './release-version.js';
import { info, success } from './ux.js';

/** GitHub creates the run of a tag push or dispatch a few seconds later. */
const runLookup = { attempts: 12, intervalMs: 5000 };

export async function publishNpm(cwd: string, tag: string, rerun: boolean): Promise<void> {
    const { repository, file } = releaseWorkflow;

    let runId = rerun ? undefined : await waitForRun(tag);
    let status = runId ? await followRun(runId, cwd) : undefined;
    if (!runId || status === 'skipped') {
        const previous = runId ?? (await latestRunId(tag));
        await run('gh', ['workflow', 'run', file, '--repo', repository, '--ref', tag], {
            cwd,
            verbosity: RunVerbosity.Command,
        });
        runId = await waitForRun(tag, previous);
        if (!runId) {
            throw new Error(`Could not find the Release workflow run for ${tag}.`);
        }
        status = await followRun(runId, cwd);
    }
    if (status !== 'done') {
        throw new Error(`Release workflow run ${runId} did not publish ${tag} to npm (${status}).`);
    }
    success(`Published ${tag} to npm.`);
}

async function followRun(runId: string, cwd: string) {
    const { repository } = releaseWorkflow;
    info(`Following https://github.com/${repository}/actions/runs/${runId}`);
    // Check the publishing outcome ourselves so a skipped run can be retried.
    await run('gh', ['run', 'watch', runId, '--repo', repository], {
        cwd,
        verbosity: RunVerbosity.Output,
    });
    return inspectNpmRun(runId);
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
    const latest = await findLatestReleaseRun(tag);
    return latest ? String(latest.databaseId) : undefined;
}
