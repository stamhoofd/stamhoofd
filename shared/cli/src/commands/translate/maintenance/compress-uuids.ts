import { BaseCommand } from '../../../base-command.js';
import { compressUuids } from 'i18n-uuid/compress-uuids';
import { withTranslationSourceFormatting } from '../../../runtime/translation-format.js';
import { translationStep } from '../../../runtime/translation-progress.js';

export default class TranslateCompressUuids extends BaseCommand {
    static summary = 'Convert translation UUIDs to compact keys';
    static description =
        'Rewrite keys in source and translation files. Key registration already includes this operation; normally use auto or manual keys instead.';

    async run(): Promise<void> {
        await this.parse(TranslateCompressUuids);
        await withTranslationSourceFormatting(async (onSourceWrite) => {
            await translationStep(
                'Compress translation keys',
                (onProgress) => compressUuids(onProgress, onSourceWrite),
                (count) => `Compressed ${count} translation keys`,
            );
        });
    }
}
