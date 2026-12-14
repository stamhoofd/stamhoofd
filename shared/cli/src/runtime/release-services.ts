import { processError } from '@stamhoofd/node-opentelemetry-process';
import { exec, execResult } from './process.js';
import { announceRelease } from './release-announcement.js';
import { releaseWorkflow } from './release-version.js';
import { resolveSlackConfig } from './slack.js';
import { info, success } from './ux.js';

const slackReceipt = '<!-- stamhoofd: release announced in Slack -->';
const quietCapture = { capture: true, label: false } as const;

type NpmStatus = 'missing' | 'running' | 'failed' | 'done' | 'skipped';
type ReleaseRun = { databaseId: number; status: string; conclusion: string; event: string };
type ReleaseNotes = { body: string; url?: string };

/** The latest run of the public Release workflow for this tag. */
export async function findLatestReleaseRun(tag: string): Promise<ReleaseRun | undefined> {
    const { stdout } = await exec(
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
            'databaseId,status,conclusion,event',
        ],
        quietCapture,
    );
    const [latest] = JSON.parse(stdout) as ReleaseRun[];
    if (
        latest !== undefined &&
        (!Number.isSafeInteger(latest.databaseId) ||
            typeof latest.status !== 'string' ||
            typeof latest.conclusion !== 'string' ||
            typeof latest.event !== 'string')
    ) {
        throw new Error(`GitHub returned an invalid Release workflow run for ${tag}.`);
    }
    return latest;
}

async function inspectNpm(tag: string): Promise<NpmStatus> {
    const latest = await findLatestReleaseRun(tag);
    if (
        !latest ||
        (latest.event === 'push' &&
            latest.conclusion !== 'success' &&
            latest.conclusion !== 'skipped')
    ) {
        const { stdout } = await exec(
            'git',
            [
                'log',
                '-1',
                '--format=%(trailers:key=Stamhoofd-Skip-Npm,valueonly)',
                `refs/tags/${tag}`,
                '--',
            ],
            quietCapture,
        );
        if (stdout.split('\n').some((value) => value.trim() === 'true')) return 'skipped';
    }
    if (!latest) return 'missing';
    if (latest.status !== 'completed') return 'running';
    return inspectNpmRun(String(latest.databaseId));
}

/** Check the specific run that was inspected or watched, including the actual Publish step. */
export async function inspectNpmRun(runId: string): Promise<Exclude<NpmStatus, 'missing'>> {
    const { stdout } = await exec(
        'gh',
        [
            'run',
            'view',
            runId,
            '--repo',
            releaseWorkflow.repository,
            '--json',
            'status,conclusion,jobs',
        ],
        quietCapture,
    );
    const { status, conclusion, jobs } = JSON.parse(stdout) as {
        status: string;
        conclusion: string;
        jobs: {
            name: string;
            conclusion: string;
            steps: { name: string; conclusion: string }[];
        }[];
    };
    if (status !== 'completed') return 'running';
    if (conclusion === 'skipped') return 'skipped';
    if (conclusion !== 'success') return 'failed';

    const job = jobs.find((job) => job.name === 'Publish to npm');
    if (!job) throw new Error(`Release workflow run ${runId} has no Publish to npm job.`);
    if (job.conclusion === 'skipped') return 'skipped';
    if (job.conclusion !== 'success') return 'failed';

    const step = job.steps.find((step) => step.name === 'Publish');
    if (!step) throw new Error(`Release workflow run ${runId} has no Publish step.`);
    if (step.conclusion === 'skipped') return 'skipped';
    return step.conclusion === 'success' ? 'done' : 'failed';
}

async function findPublishedRelease(tag: string): Promise<ReleaseNotes | undefined> {
    // The REST endpoint looks up published releases only. A draft is not public.
    const args = [
        'api',
        '--hostname',
        'github.com',
        `repos/${releaseWorkflow.repository}/releases/tags/${encodeURIComponent(tag)}`,
        '--jq',
        '{body: (.body // ""), url: .html_url}',
    ];
    const result = await execResult('gh', args, quietCapture);
    if (result.code === 1 && !result.reason && /^gh: .+ \(HTTP 404\)$/m.test(result.stderr)) {
        return undefined;
    }
    if (result.code !== 0) {
        throw processError(`Could not check the GitHub release for ${tag}.`, 'gh', result);
    }
    const release = JSON.parse(result.stdout) as ReleaseNotes;
    if (typeof release.body !== 'string' || typeof release.url !== 'string' || !release.url) {
        throw new Error(`GitHub returned invalid release notes for ${tag}.`);
    }
    return release;
}

/** Read public release progress. Probe failures reject rather than being reported as missing. */
export async function inspectReleaseServices(
    tag: string,
): Promise<{ npm: NpmStatus; github: boolean; slack: 'done' | 'unknown' }> {
    const [npm, release] = await Promise.all([inspectNpm(tag), findPublishedRelease(tag)]);
    return {
        npm,
        github: release !== undefined,
        slack: release?.body.includes(slackReceipt) ? 'done' : 'unknown',
    };
}

/** Carry the receipt forward when replacing the generated notes on GitHub. */
export function preserveSlackReceipt(body: string, existingBody: string): string {
    if (existingBody.includes(slackReceipt) && !body.includes(slackReceipt)) {
        return `${body}\n\n${slackReceipt}`;
    }
    return body;
}

/** Announce an existing public release and record completion after Slack has accepted all messages. */
export async function announcePublishedRelease(tag: string): Promise<void> {
    const release = await findPublishedRelease(tag);
    if (!release) throw new Error(`No published GitHub release for ${tag}.`);
    await announceReleaseWithReceipt(tag, release, ['--repo', releaseWorkflow.repository]);
}

/** Shared Slack send and receipt write for newly created and existing GitHub releases. */
export async function announceReleaseWithReceipt(
    tag: string,
    release: ReleaseNotes,
    repoArgs: string[],
    cwd?: string,
): Promise<void> {
    if (release.body.includes(slackReceipt)) return;

    const resolution = await resolveSlackConfig();
    if ('unavailable' in resolution) throw new Error(resolution.unavailable);

    info('Announcing the release in Slack #development…');
    const { replyCount } = await announceRelease(resolution.config, {
        tag,
        releaseUrl: release.url,
        notesBody: release.body,
    });
    try {
        // Re-read the notes so edits made during the Slack send are preserved.
        const { stdout } = await exec(
            'gh',
            ['release', 'view', '--json', 'body', ...repoArgs, '--', tag],
            { ...quietCapture, cwd },
        );
        const { body } = JSON.parse(stdout) as { body: string };
        if (!body.includes(slackReceipt)) {
            await exec('gh', ['release', 'edit', '--notes-file', '-', ...repoArgs, '--', tag], {
                cwd,
                input: `${body}\n\n${slackReceipt}`,
                label: false,
            });
        }
    } catch (error) {
        throw new Error(
            `Slack accepted the announcement for ${tag}, but its receipt could not be recorded: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
        );
    }
    success(
        `Announced ${tag} in Slack (release notes in ${replyCount} thread ${replyCount === 1 ? 'reply' : 'replies'}).`,
    );
}
