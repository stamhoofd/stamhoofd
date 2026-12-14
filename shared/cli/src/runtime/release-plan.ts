import type { inspectReleaseServices } from './release-services.js';

export const releaseSteps = [
    'translations',
    'structures',
    'version',
    'npm',
    'github',
    'slack',
] as const;
export type ReleaseStep = (typeof releaseSteps)[number];
export type ReleaseServices = Awaited<ReturnType<typeof inspectReleaseServices>>;

export function isPublishingStep(step: ReleaseStep) {
    return step === 'npm' || step === 'github' || step === 'slack';
}

export function parseSteps(value: string | undefined): ReleaseStep[] | undefined {
    if (value === undefined) return undefined;
    return value.split(',').map((part) => {
        const step = releaseSteps.find((name) => name === part.trim());
        if (!step)
            throw new Error(
                `Unknown release step "${part}". Choose from ${releaseSteps.join(', ')}.`,
            );
        return step;
    });
}

export type ReleaseState = {
    private: boolean;
    /** Only set when finishing an existing public tag. */
    services?: ReleaseServices;
    translated: boolean | undefined;
    structures?: { pending: boolean; version: number };
};

export function releaseChoices(state: ReleaseState, only?: ReleaseStep[], skip?: ReleaseStep[]) {
    const { services, structures } = state;
    const choices: {
        value: ReleaseStep;
        name: string;
        checked: boolean;
        disabled: string | false;
    }[] = [];
    function add(value: ReleaseStep, name: string, done = false, enabled = true) {
        const excluded = only
            ? !only.includes(value)
            : skip?.includes(value) ||
              (!services && skip?.includes('version') && isPublishingStep(value)) ||
              (!services?.github && skip?.includes('github') && value === 'slack');
        choices.push({
            value,
            name,
            checked: !done && !excluded && (enabled || !!only),
            disabled: done ? 'already done' : excluded ? 'skipped' : false,
        });
    }
    if (!services && !state.private) {
        const label =
            state.translated === undefined
                ? 'status unknown'
                : state.translated
                  ? 'up to date'
                  : 'register keys and machine-translate';
        add('translations', `Translations · ${label}`, false, !state.translated);
    }
    if (structures) {
        add(
            'structures',
            `Structures · ${structures.version}${structures.pending ? ` → ${structures.version + 1}` : ''}`,
            !structures.pending,
        );
    }
    add('version', 'Version · commit, tag and push', !!services);
    if (!state.private) {
        const npm = services?.npm;
        const action =
            npm === 'failed'
                ? 'retry failed workflow'
                : npm === 'running'
                  ? 'follow workflow'
                  : npm === 'skipped'
                    ? 'publish deferred packages'
                    : 'publish packages';
        add('npm', `npm · ${action}`, npm === 'done', npm !== 'skipped');
        add('github', 'GitHub · publish release notes', services?.github);
        const unknown = services?.github && services.slack === 'unknown';
        add(
            'slack',
            unknown ? 'Slack · no receipt, may already be announced' : 'Slack · announce release',
            services?.slack === 'done',
            !unknown,
        );
    }
    return choices;
}

/** Always execute in dependency order, regardless of selection order. */
export function planRelease(state: ReleaseState, selected: ReleaseStep[]): ReleaseStep[] {
    const steps = releaseSteps.filter((step) => selected.includes(step));
    if (state.private && steps.some((step) => step !== 'version' && step !== 'structures')) {
        throw new Error('Private releases only support structures and version.');
    }
    if (!state.services && !steps.includes('version') && steps.some(isPublishingStep)) {
        throw new Error('Publishing requires the version step or an existing public tag.');
    }
    if (steps.includes('slack') && !steps.includes('github') && !state.services?.github) {
        throw new Error('Slack requires the GitHub step or an existing GitHub release.');
    }
    return steps;
}
