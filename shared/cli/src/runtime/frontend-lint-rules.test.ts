import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Rules = Record<string, unknown>;
type LintConfig = { files?: string[]; rules?: Rules };

const root = fileURLToPath(new URL('../../../../', import.meta.url));

/** Loads the configurations in Node, because Vitest imports some CommonJS lint plugins differently. */
function loadConfigs(): Record<'eslint' | 'typeChecked' | 'oxlint', LintConfig[]> {
    const script = `
        import eslint from 'eslint-plugin-stamhoofd';
        import { configs } from 'oxlint-plugin-stamhoofd';
        const pick = list => list.map(({ files, rules }) => ({ files, rules }));
        console.log(JSON.stringify({
            eslint: pick(eslint.configs.frontend),
            typeChecked: pick(eslint.configs.frontendTypeChecked),
            oxlint: pick(configs.frontendTypeAware.overrides),
        }));
    `;
    return JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
            cwd: root,
            encoding: 'utf8',
        }),
    );
}

/** The rules that are enabled in a TypeScript file that is not a test. */
function enabledRules(configs: LintConfig[]) {
    const rules: Rules = {};
    for (const { files, rules: configRules } of configs) {
        if (!files || files.includes('**/*.ts')) Object.assign(rules, configRules);
    }
    return Object.entries(rules)
        .filter(([, value]) => !['off', 0].includes([value].flat()[0] as string | number))
        .map(([name]) => name);
}

describe('frontend lint rules', () => {
    // Loading all lint plugins in a new process is slow on a busy machine
    it('runs every type-aware rule that ESLint skips in Oxlint', () => {
        const configs = loadConfigs();
        const remaining = enabledRules(configs.eslint);
        const oxlint = enabledRules(configs.oxlint);
        const skipped = enabledRules(configs.typeChecked)
            .filter((rule) => !remaining.includes(rule))
            .map((rule) => rule.replace('@typescript-eslint/', 'typescript/'));

        expect(skipped).toContain('typescript/no-floating-promises');
        expect(skipped.filter((rule) => !oxlint.includes(rule))).toEqual([]);
    }, 60_000);
});
