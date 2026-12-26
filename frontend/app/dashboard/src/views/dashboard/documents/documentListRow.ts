import type { ListRow, ListRowPill } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { Document } from '@stamhoofd/structures';
import { DocumentStatus, DocumentStatusHelper } from '@stamhoofd/structures';

const defaults = ['status', 'warnings', 'createdAt'];

export const documentStatusVisuals: Record<DocumentStatus, Omit<ListRowPill, 'label'>> = {
    [DocumentStatus.Published]: { icon: 'success', variant: 'success' },
    [DocumentStatus.Draft]: { icon: 'edit' },
    [DocumentStatus.MissingData]: { icon: 'partially', variant: 'warning' },
    [DocumentStatus.Deleted]: { icon: 'trash', variant: 'error' },
};

export const documentListRow: ListRow<Document> = {
    getTitle: document => splitDescription(document).title || $t('%CL'),
    isDefaultField: column => defaults.includes(column.id),
    getContent(document, fields) {
        const { status } = document;
        const warnings = fields.text('warnings');
        return {
            suffix: fields.text('number'),
            facts: [splitDescription(document).detail, fields.text('createdAt')],
            pills: [
                fields.has('status') && status !== DocumentStatus.Published ? { label: DocumentStatusHelper.getName(status), ...documentStatusVisuals[status] } : undefined,
                warnings ? { label: warnings, icon: 'warning', variant: 'warning' } : undefined,
            ],
        };
    },
};

/** DocumentTemplate builds the description as "member, group (debtor)". */
function splitDescription({ data: { description } }: Document): { title: string; detail: string } {
    const [title, ...detail] = description.split(', ');
    return { title, detail: detail.join(', ') };
}
