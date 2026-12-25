import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { ListRowFields } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { Document, DocumentData, DocumentStatus } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { documentListRow } from './documentListRow';

function getRow(status: DocumentStatus, { description = '', warnings = '', visible = ['status', 'warnings'] } = {}) {
    const document = Document.create({ status, data: DocumentData.create({ name: 'Fiscaal attest', description }), templateId: '' });
    const columns = visible.map(id => new Column<Document, string>({ id, name: id, getValue: () => id === 'warnings' ? warnings : status }));
    const { facts = [], pills = [] } = documentListRow.getContent(document, new ListRowFields(document, columns));
    return { title: documentListRow.getTitle(document), facts: facts.filter(Boolean), pills: pills.filter(pill => !!pill).map(pill => pill.icon) };
}

test.each([
    { status: DocumentStatus.Published, pills: [] },
    { status: DocumentStatus.Draft, pills: ['edit'] },
    { status: DocumentStatus.MissingData, pills: ['partially'] },
    { status: DocumentStatus.Deleted, pills: ['trash'] },
])('shows a pill for $status only if it is not the normal status', ({ status, pills }) => {
    expect(getRow(status).pills).toEqual(pills);
    expect(getRow(status, { visible: [] }).pills).toEqual([]);
});

test('keeps showing the warnings of a published document', () => {
    expect(getRow(DocumentStatus.Published, { warnings: '3 waarschuwingen' }).pills).toEqual(['warning']);
    expect(getRow(DocumentStatus.Published, { warnings: '3 waarschuwingen', visible: ['status'] }).pills).toEqual([]);
});

test('uses the member as the title, and everything else of the description as detail', () => {
    expect(getRow(DocumentStatus.Published, { description: 'Jules Claes, Kamp, week 2 (Tom Claes)' })).toMatchObject({ title: 'Jules Claes', facts: ['Kamp, week 2 (Tom Claes)'] });
    expect(getRow(DocumentStatus.Published, { description: 'Jules Claes' })).toMatchObject({ title: 'Jules Claes', facts: [] });
    expect(getRow(DocumentStatus.Published).title).not.toBe('');
});
