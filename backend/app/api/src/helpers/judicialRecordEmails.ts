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
 * stopped during sending are picked up again the next day.
 */
export function judicialRecordEmailedAtExpression(): SQLExpression {
    const column = (name: string) => SQL.column(EmailRecipient.table, name);

    return new SQLSubQuery(
        SQL.select(new SQLMax(column('createdAt')))
            .from(SQL.table(EmailRecipient.table))
            .where(column('memberId'), SQL.column('members', 'id'))
            .where(column('emailType'), judicialRecordEmailTypes)
            .where(
                SQL.where(column('sentAt'), SQLWhereSign.NotEqual, null).or(
                    column('failCount'),
                    SQLWhereSign.Greater,
                    0,
                ),
            ),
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
