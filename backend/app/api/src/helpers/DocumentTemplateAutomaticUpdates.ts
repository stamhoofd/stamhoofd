import type { DocumentTemplate } from '@stamhoofd/models';

/**
 * When a published template stops changing its documents automatically. The disable-auto-update-documents cron
 * applies this every night; restoring a deleted template, which the cron skipped, applies it too.
 */
export const DocumentTemplateAutomaticUpdates = {
    /**
     * Fiscal certificates of a year stop changing on 1 March of the next year
     */
    getFiscalEnd(year: number): Date {
        return new Date(year + 1, 2, 1);
    },

    /**
     * Other templates stop changing when they were published before this date (the night after 89 days)
     */
    getPublishedBefore(now: Date): Date {
        const date = new Date(now);
        date.setDate(date.getDate() - 89);
        return date;
    },

    hasEnded(
        template: Pick<DocumentTemplate, 'year' | 'publishedAt' | 'privateSettings'>,
        now: Date,
    ): boolean {
        if (template.privateSettings.templateDefinition.type === 'fiscal') {
            return now >= this.getFiscalEnd(template.year);
        }
        return template.publishedAt !== null && template.publishedAt < this.getPublishedBefore(now);
    },
};
