import { Args, Flags } from '@oclif/core';
import { BaseCommand } from '../base-command.js';
import { dryRunFlag, yesFlag } from '../command-flags.js';
import { getProjectPath } from '../context/project-path.js';
import { run } from '../runtime/command-runner.js';
import { checkbox, input, requireInteractive, select } from '../runtime/prompts.js';
import {
    assertReleaseVersionAvailable,
    inspectReleaseCheckout,
} from '../runtime/release-checkout.js';
import { getReleaseVersion } from '../runtime/release-notes.js';
import { publishNpm } from '../runtime/release-npm.js';
import { publishGithub, previewNotes } from '../runtime/release-publish.js';
import { configureTrust } from '../runtime/release-trust.js';
import {
    isPublishingStep,
    parseSteps,
    planRelease,
    releaseChoices,
    releaseSteps,
} from '../runtime/release-plan.js';
import type { ReleaseServices, ReleaseState, ReleaseStep } from '../runtime/release-plan.js';
import { prepareTranslations, translationsPrepared } from '../runtime/release-preparation.js';
import { announcePublishedRelease, inspectReleaseServices } from '../runtime/release-services.js';
import { getNextReleaseVersion, releaseBumps, releaseVersion } from '../runtime/release-version.js';
import { increaseStructuresVersion, inspectStructures } from '../runtime/structures-version.js';
import { confirm, info, success, warning } from '../runtime/ux.js';

export default class Release extends BaseCommand {
    static usage = [
        'release [VERSION] [--only STEPS | --skip STEPS] [--private] [--dry-run] [--yes]',
        'release [--resume | --tag TAG] [--only STEPS | --skip STEPS] [--dry-run] [--yes]',
        'release --notes [--from REF] [--to REF] [--no-translate]',
        'release --trust [--package NAME] [--dry-run]',
    ];
    static summary = 'Prepare, tag and publish a release, or finish an interrupted one';
    static description = `Select steps interactively or use --only or --skip with a comma-separated list: ${releaseSteps.join(', ')}. Completed steps are skipped. Use --yes for unattended runs.`;
    static examples = [
        'stam release',
        'stam release minor --skip translations,slack',
        'stam release 2.164.0 --dry-run',
        'stam release --resume',
        'stam release --only npm,github,slack --yes',
        'stam release patch --private',
        'stam release --notes',
        'stam release --trust --dry-run',
    ];
    static args = {
        version: Args.string({
            description: 'patch, minor, major or an explicit higher major.minor.patch',
        }),
    };
    static flags = {
        tag: Flags.string({
            description: 'Finish an existing public tag (vX.Y.Z).',
            exclusive: ['private'],
        }),
        notes: Flags.boolean({
            description: 'Preview notes without releasing.',
            exclusive: ['only', 'skip', 'resume', 'private', 'tag'],
        }),
        from: Flags.string({ description: 'Start ref for release notes (exclusive).' }),
        to: Flags.string({
            description: 'End ref for --notes (default HEAD).',
            dependsOn: ['notes'],
        }),
        'no-translate': Flags.boolean({
            description: 'Omit the Dutch translation of release notes.',
        }),
        provider: Flags.string({ description: 'AI provider for release notes.' }),
        model: Flags.string({ description: 'AI model for release notes.' }),
        trust: Flags.boolean({
            description: 'Configure npm trusted publishing instead of releasing.',
            exclusive: [
                'only',
                'skip',
                'resume',
                'private',
                'tag',
                'notes',
                'from',
                'no-translate',
                'provider',
                'model',
            ],
        }),
        package: Flags.string({
            description: 'Limit --trust to named public packages (repeatable).',
            multiple: true,
            dependsOn: ['trust'],
        }),
        only: Flags.string({ description: 'Select only these steps.', exclusive: ['skip'] }),
        skip: Flags.string({ description: 'Omit these steps.' }),
        resume: Flags.boolean({
            description: 'Continue the current release instead of starting a new one.',
        }),
        private: Flags.boolean({
            description: 'Release private to the private remote without public publishing.',
        }),
        'dry-run': dryRunFlag,
        yes: yesFlag,
    };

    async run(): Promise<void> {
        const { args, flags, raw } = await this.parse(Release);
        const cwd = getProjectPath();
        const verbosity = this.resolveRunVerbosity(flags, Release.verbosity, raw);
        const only = parseSteps(flags.only);
        const skip = parseSteps(flags.skip);
        const dryRun = flags['dry-run'];
        if (
            args.version &&
            !releaseBumps.some((bump) => bump === args.version) &&
            !/^\d+\.\d+\.\d+$/.test(args.version)
        )
            throw new Error('Expected patch, minor, major or X.Y.Z. Select steps with --only.');
        if (args.version && (flags.notes || flags.trust || flags.tag || flags.resume))
            throw new Error('Only specify a version when starting a new release.');
        if (flags.trust) return configureTrust(cwd, flags.package ?? [], dryRun);
        const notes = {
            from: flags.from,
            skipTranslation: flags['no-translate'],
            provider: flags.provider,
            model: flags.model,
        };
        if (flags.notes) return previewNotes(cwd, flags.to ?? 'HEAD', notes);
        if (flags.tag !== undefined && !/^v\d+\.\d+\.\d+$/.test(flags.tag))
            throw new Error('Expected --tag vX.Y.Z.');
        if (flags.tag && only?.some((step) => !isPublishingStep(step)))
            throw new Error('--tag only supports npm, github and slack.');
        const interactive = !flags.yes && !dryRun;
        if (interactive) requireInteractive('Pass --yes to run the selected release steps.');
        if (flags.private && only?.some((step) => step !== 'version' && step !== 'structures')) {
            throw new Error('Private releases only support structures and version.');
        }
        const remote = flags.private ? 'private' : 'origin';
        const current = flags.tag?.slice(1) ?? (await getReleaseVersion(cwd));
        const checkout = await inspectReleaseCheckout(cwd, remote, current);
        const target = `${remote}/${checkout.branch}`;
        info(
            `${flags.tag ? 'Selected' : 'Current'} version: ${current} · ${target}${checkout.ahead ? ' (local commits ahead)' : ''}`,
        );

        const publishOnly = only?.every(isPublishingStep);
        const resume = flags.resume || !!flags.tag || publishOnly;
        let services: ReleaseServices | undefined;
        if (resume && args.version)
            throw new Error('Do not specify a new version when resuming a published tag.');
        if (resume && !checkout.tagged)
            throw new Error(
                `No tag v${current} on ${remote}. Run stam release${flags.private ? ' --private' : ''} to continue local preparation.`,
            );
        if (flags.private && flags.resume) {
            info(`Private release v${current} is already tagged.`);
            return;
        }
        if (
            !flags.private &&
            !args.version &&
            checkout.tagged &&
            (resume || (checkout.atTag && !only))
        ) {
            if (!checkout.localTag) {
                throw new Error(`Fetch v${current} from origin before resuming this release.`);
            }
            const status = await inspectReleaseServices(`v${current}`);
            info(
                `v${current} · npm: ${status.npm} · GitHub: ${status.github ? 'published' : 'missing'} · Slack: ${status.slack}`,
            );
            if (resume || dryRun) {
                services = status;
            } else if (interactive) {
                const action = await select({
                    message: 'What would you like to do?',
                    choices: [
                        { value: 'resume', name: `Review remaining steps for v${current}` },
                        { value: 'new', name: 'Start a new release' },
                        { value: 'cancel', name: 'Cancel' },
                    ],
                });
                if (action === 'cancel') return;
                if (action === 'resume') services = status;
            }
        }
        const [structures, translated] = await Promise.all([
            services ? undefined : inspectStructures(cwd),
            !flags.private && !services && !only && !skip?.includes('translations')
                ? translationsPrepared().catch((error: unknown) => {
                      warning(
                          `Could not determine translation status: ${error instanceof Error ? error.message : String(error)}`,
                      );
                      return undefined;
                  })
                : false,
        ]);
        const state = { private: !!flags.private, services, structures, translated };
        const choices = releaseChoices(state, only, skip);
        const steps = await chooseSteps(state, choices, interactive);
        let version = current;
        if (steps.includes('version')) {
            const bump = args.version ?? (interactive ? await chooseBump(current) : undefined);
            if (bump) {
                version = getNextReleaseVersion(current, bump);
                await assertReleaseVersionAvailable(cwd, remote, version);
            } else if (dryRun) {
                version = '<next>';
            } else {
                throw new Error(
                    'Pass patch, minor, major or an explicit version for an unattended release.',
                );
            }
        }
        const tag = `v${version}`;
        info(
            `${dryRun ? 'Dry run: ' : ''}${services || steps.includes('version') ? tag : 'Preparation'} → ${target}`,
        );
        for (const choice of choices) {
            const status = steps.includes(choice.value) ? 'run' : choice.disabled || 'skipped';
            info(`  ${choice.name} · ${status}`);
        }
        if (dryRun || !steps.length) return;
        if (!services && steps.some(isPublishingStep)) {
            await run('gh', ['auth', 'status', '--hostname', 'github.com'], { cwd, verbosity });
        }
        if (steps.includes('translations'))
            warning('Machine translation can make paid AI requests.');
        if (interactive && !(await confirm('Run these release steps?'))) return;

        for (const [index, step] of steps.entries()) {
            info(`[${index + 1}/${steps.length}] ${step}`);
            try {
                switch (step) {
                    case 'translations':
                        await prepareTranslations(cwd, checkout.branch, flags.yes);
                        break;
                    case 'structures':
                        // Local preparation can put us ahead of the remote, but the checkout must still be clean.
                        await inspectReleaseCheckout(cwd, remote, current);
                        await increaseStructuresVersion({
                            cwd,
                            branch: checkout.branch,
                            force: true,
                            verbosity,
                        });
                        break;
                    case 'version':
                        await releaseVersion({
                            cwd,
                            version,
                            remote,
                            verbosity,
                            skipNpm: !flags.private && !steps.includes('npm'),
                        });
                        break;
                    case 'npm':
                        await publishNpm(
                            cwd,
                            tag,
                            services?.npm === 'failed' || services?.npm === 'skipped',
                        );
                        break;
                    case 'github':
                        await publishGithub(cwd, tag, notes);
                        break;
                    case 'slack':
                        await announcePublishedRelease(tag);
                        break;
                }
            } catch (error) {
                warning(
                    `Stopped at ${step}. Review the checkout and run stam release${flags.private ? ' --private' : ''} to continue.`,
                );
                throw error;
            }
        }
        success('Selected release steps completed.');
    }
}

async function chooseSteps(
    state: ReleaseState,
    choices: ReturnType<typeof releaseChoices>,
    interactive: boolean,
) {
    if (!interactive || choices.every((choice) => choice.disabled)) {
        return planRelease(
            state,
            choices.filter((choice) => choice.checked).map((choice) => choice.value),
        );
    }
    const selected = await checkbox<ReleaseStep>({
        message: 'Select release steps',
        choices,
        validate: (values) => {
            try {
                planRelease(
                    state,
                    values.map((choice) => choice.value),
                );
                return true;
            } catch (error) {
                return (error as Error).message;
            }
        },
    });
    return planRelease(state, selected);
}

async function chooseBump(current: string) {
    const bump = await select({
        message: 'Which version do you want to release?',
        choices: [
            ...releaseBumps.map((value) => ({
                value,
                name: `${value} (${getNextReleaseVersion(current, value)})`,
            })),
            { value: 'custom', name: 'Custom version' },
        ],
    });
    return bump === 'custom' ? input({ message: 'Version (major.minor.patch)' }) : bump;
}
