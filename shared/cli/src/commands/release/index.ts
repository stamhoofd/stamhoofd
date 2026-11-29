import { BaseCommand } from '../../base-command.js';
import { showHelp } from '../../runtime/show-help.js';

export default class Release extends BaseCommand {
    static summary = 'Version, tag and publish releases';
    static description =
        'Replace ...NextVersion by the next structures version, give every public package the next version and push its tag (which publishes it to npm), follow, rerun or set up npm publishing, and preview or publish the release notes.';
    static examples = [
        'stam release bump-structures',
        'stam release version',
        'stam release npm',
        'stam release trust',
        'stam release notes',
        'stam release publish',
    ];

    async run(): Promise<void> {
        await showHelp(this.config, ['release']);
    }
}
