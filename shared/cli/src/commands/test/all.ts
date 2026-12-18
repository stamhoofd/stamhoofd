import { BaseCommand } from '../../base-command.js';
import { ciFlag, mysqlFlag, mysqlTargetFromFlag } from '../../command-flags.js';
import { testE2e, testUnit } from '../../runtime/monorepo-runner.js';

export default class TestAll extends BaseCommand {
    static summary = 'Run unit and Playwright tests';
    static description =
        'Use this when you want broad confidence locally before pushing changes that touch both backend and frontend behavior.';
    static examples = ['stam test all --ci', 'stam test all --quiet'];

    static flags = { ...this.verbosityFlags(), ci: ciFlag, mysql: mysqlFlag };

    async run(): Promise<void> {
        const { flags, context } = await this.parseWithContext(TestAll);
        const mysql = mysqlTargetFromFlag(flags.mysql);
        await testUnit(context, { ci: flags.ci, mysql });
        await testE2e(context, { ci: flags.ci, clear: false, ui: false, mysql });
    }
}
