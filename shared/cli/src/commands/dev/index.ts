import path from 'node:path';
import { Args, Flags } from '@oclif/core';
import { withSpan } from '@stamhoofd/common-opentelemetry-decorators';
import { BaseCommand } from '../../base-command.js';
import { openFlag, servicesOptionFlag, stripeFlag } from '../../command-flags.js';
import { getProjectPath } from '../../context/project-path.js';
import { showHelp } from '../../runtime/show-help.js';
import { devCaptureSelectors, traceDetails } from '../../runtime/dev-trace-view.js';
import { checkNodeVersion, printNodeVersionStatus } from '../../workflows/setup-node.js';
import { DevTarget, runDev } from '../../workflows/start-dev.js';

const devTargets = Object.values(DevTarget);

export default class Dev extends BaseCommand {
    static override exportCommandTraces = false;
    static summary = 'Run local development targets';
    static description =
        'Use this to start the full stack, only the backend, only the frontend, or a single inferred local instance.';
    static examples = [
        'stam dev all --env keeo --open',
        'stam dev all --docs',
        'stam dev backend --env keeo --name feature-payments --stripe',
        'stam dev frontend --name feature-payments --services',
        'stam dev docs',
    ];

    static args = {
        target: Args.string({
            description: 'Development target to start',
            options: [...devTargets],
            required: false,
        }),
    };

    static flags = {
        ...BaseCommand.instanceFlags,
        services: servicesOptionFlag,
        stripe: stripeFlag,
        open: openFlag,
        docs: Flags.boolean({
            default: false,
            description: 'Also start the docs site (all target only)',
        }),
        'trace-filter': Flags.string({
            description: `Show every matching local request or job (also STAM_DEV_CAPTURE). Choices: ${devCaptureSelectors.join(', ')}`,
        }),
        'trace-detail': Flags.option({
            options: traceDetails,
            default: 'compact',
            description:
                'Local traces: one-line summary, compact timing and problem branches, or full waterfall',
        })(),
    };

    async run(): Promise<void> {
        const parsed = await this.parse(Dev);
        const { args, flags } = parsed;
        if (!args.target) {
            await showHelp(this.config, ['dev']);
            return;
        }

        const target = parseDevTarget(args.target);
        if (flags.docs && target !== DevTarget.All) {
            this.error(
                '--docs requires the all target. Use stam dev docs to start only the docs site.',
            );
        }
        const traceFilter = flags['trace-filter'] ?? process.env.STAM_DEV_CAPTURE;
        if (traceFilter !== undefined) {
            if (!devCaptureSelectors.includes(traceFilter)) {
                this.error(
                    `Unsupported trace selector. Choices: ${devCaptureSelectors.join(', ')}.`,
                );
            }
            if (target === DevTarget.Frontend || target === DevTarget.Docs) {
                this.error('--trace-filter requires the all, instance, or backend target.');
            }
        }
        const rootDir = path.resolve(getProjectPath());
        const nodeCheck = await checkNodeVersion(rootDir);
        if (!nodeCheck.ok) {
            printNodeVersionStatus(nodeCheck);
            return;
        }

        const { context } = await withSpan(
            'dev.workspace',
            () => this.parseWithContext(Dev, parsed),
            { label: 'Resolving development workspace' },
        );
        await runDev(context, target, {
            services: flags.services ?? target !== DevTarget.Frontend,
            stripe: flags.stripe,
            open: flags.open,
            docs: flags.docs,
            traceFilter,
            traceDetail: flags['trace-detail'],
        });
    }
}

function parseDevTarget(target: string): DevTarget {
    if (isDevTarget(target)) {
        return target;
    }

    throw new Error(`Unsupported dev target: ${target}`);
}

function isDevTarget(target: string): target is DevTarget {
    return devTargets.includes(target as DevTarget);
}
