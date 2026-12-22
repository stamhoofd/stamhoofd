import { EmailRecipient, JudicialRecord } from '@stamhoofd/models';
import type { SQLExpression } from '@stamhoofd/node-sql';
import { SQL, SQLMax, SQLSubQuery, SQLWhereSign } from '@stamhoofd/node-sql';
import { EmailTemplateType } from '@stamhoofd/structures';

/** The emails that ask a member to upload an extract. */
const judicialRecordEmailTypes = [
    EmailTemplateType.JudicialRecordRequired,
    EmailTemplateType.JudicialRecordReminder,
];

/**
 * When a member (or a parent) was last asked by email to upload an extract, null when that never happened.
 *
 * Recipients that were created but never attempted don't count, so members that were skipped because the server
 * stopped during sending are picked up again the next day. A duplicate is never sent itself: two members can share
 * an address and get the same email, and then the recipient that was sent counts for both.
 */
export function judicialRecordEmailedAtExpression(): SQLExpression {
    const column = (name: string) => SQL.column(EmailRecipient.table, name);
    const original = 'original_recipient';
    const isAttempted = (table: string) =>
        SQL.where(SQL.column(table, 'sentAt'), SQLWhereSign.NotEqual, null).or(
            SQL.column(table, 'failCount'),
            SQLWhereSign.Greater,
            0,
        );

    return new SQLSubQuery(
        SQL.select(new SQLMax(column('createdAt')))
            .from(SQL.table(EmailRecipient.table))
            .join(
                SQL.leftJoin(SQL.table(EmailRecipient.table, original)).where(
                    SQL.column(original, 'id'),
                    column('duplicateOfRecipientId'),
                ),
            )
            .where(column('memberId'), SQL.column('members', 'id'))
            .where(column('emailType'), judicialRecordEmailTypes)
            .where(isAttempted(EmailRecipient.table).or(isAttempted(original))),
    );
}

/** When the extract of a member was last reviewed. A member has one judicial record at most. */
export function judicialRecordReviewedAtExpression(): SQLExpression {
    return new SQLSubQuery(
        SQL.select(SQL.column(JudicialRecord.table, 'reviewedAt'))
            .from(SQL.table(JudicialRecord.table))
            .where(SQL.column(JudicialRecord.table, 'memberId'), SQL.column('members', 'id')),
    );
}
