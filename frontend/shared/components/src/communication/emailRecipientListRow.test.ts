import { Column } from '#tables/classes/Column';
import { ListRowFields } from '#tables/classes/ListRow';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { EmailRecipient } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { emailRecipientListRow } from './emailRecipientListRow';

const sentAt = new Date();
const failError = (code: string) => new SimpleErrors(new SimpleError({ code, message: 'Mailbox does not exist' }));

function getContent(data: Partial<EmailRecipient>, visible = ['email', 'sentAt', 'notifications']) {
    const recipient = EmailRecipient.create({ firstName: 'Ann', lastName: 'De Smet', email: 'ann@example.com', ...data });
    const columns = visible.map(id => new Column<EmailRecipient, string>({ id, name: id, getValue: ({ email }) => email ?? '' }));
    const { facts, note, pills = [] } = emailRecipientListRow.getContent(recipient, new ListRowFields(recipient, columns));
    return { title: emailRecipientListRow.getTitle(recipient), facts: facts?.filter(Boolean), hasNote: !!note, pills: pills.filter(pill => !!pill).map(pill => pill.variant) };
}

test.each<{ name: string; data: Partial<EmailRecipient>; hasNote: boolean; pills: string[] }>([
    { name: 'a message that arrived', data: { sentAt }, hasNote: true, pills: [] },
    { name: 'a message that is waiting', data: {}, hasNote: true, pills: [] },
    { name: 'a message that failed', data: { failError: failError('invalid_email_address') }, hasNote: false, pills: ['error'] },
    { name: 'someone who unsubscribed', data: { failError: failError('email_skipped_unsubscribed') }, hasNote: false, pills: ['warning'] },
    { name: 'a message that is sent after it failed first', data: { sentAt, failError: failError('unknown') }, hasNote: true, pills: [] },
    { name: 'a hard bounce', data: { sentAt, hardBounceError: 'unknown', softBounceError: 'full' }, hasNote: true, pills: ['error'] },
    { name: 'a soft bounce', data: { sentAt, softBounceError: 'full' }, hasNote: true, pills: ['warning'] },
    { name: 'a spam complaint', data: { sentAt, spamComplaintError: 'abuse' }, hasNote: true, pills: ['error'] },
])('only shows a pill if something went wrong: $name', ({ data, hasNote, pills }) => {
    expect(getContent(data)).toMatchObject({ hasNote, pills });
    expect(getContent(data, [])).toMatchObject({ hasNote: false, pills: [] });
});

test('uses the email address as the title when there is no name', () => {
    expect(getContent({})).toMatchObject({ title: 'Ann De Smet', facts: ['ann@example.com'] });
    expect(getContent({ firstName: null, lastName: null })).toMatchObject({ title: 'ann@example.com', facts: [] });
});
