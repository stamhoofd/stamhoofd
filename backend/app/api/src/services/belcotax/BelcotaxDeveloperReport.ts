import { Organization } from '@stamhoofd/models';

import { WebmasterReport } from '../../helpers/WebmasterReport.js';

/**
 * Where to look in belcotax_api_logs. Null for the organization means the platform, undefined that it is not known.
 */
export type BelcotaxReportIds = {
    organizationId: string | null | undefined;
    connectionId?: string | null;
    submissionId?: string | null;
    bulkId?: string | null;
    templateId?: string | null;
    documentIds?: string[];
};

const labels: [Exclude<keyof BelcotaxReportIds, 'organizationId' | 'documentIds'>, string][] = [
    ['connectionId', 'Koppeling'],
    ['submissionId', 'Zending'],
    ['bulkId', 'Bulk'],
    ['templateId', 'Sjabloon'],
];

/**
 * Mails the developers a Belcotax problem that needs a look, such as a refusal by Belcotax or an unexpected error.
 *
 * Only ids and our own descriptions go along, never fiche data (names, national register numbers, amounts,
 * addresses), nor the JSON lines or the details of the issues of FOD, which quote that data.
 */
export class BelcotaxDeveloperReport {
    /**
     * Never throws: it runs in the error handling of its caller
     */
    static async report(title: string, ids: BelcotaxReportIds, details: string[] = []) {
        const lines = ['Organisatie: ' + (await describeOrganization(ids.organizationId))];
        for (const [key, label] of labels) {
            const value = ids[key];
            if (value) {
                lines.push(label + ': ' + value);
            }
        }
        if (ids.documentIds?.length) {
            lines.push('Documenten: ' + ids.documentIds.join(', '));
        }
        WebmasterReport.report('Belcotax: ' + title, [...lines, ...details].join('\n'));
    }

    static describeError(e: unknown) {
        return 'Fout: ' + (e instanceof Error ? e.message : String(e));
    }
}

async function describeOrganization(organizationId: string | null | undefined) {
    if (organizationId === null) {
        return 'platform';
    }
    if (organizationId === undefined) {
        return 'onbekend';
    }
    try {
        const organization = await Organization.getByID(organizationId);
        if (organization) {
            return organization.name + ' (' + organizationId + ')';
        }
    } catch {
        // The id is enough to look it up
    }
    return organizationId;
}
