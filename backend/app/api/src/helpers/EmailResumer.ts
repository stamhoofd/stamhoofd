import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Email, Organization, User } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { EmailStatus } from '@stamhoofd/structures';
import { ContextInstance } from './Context.js';
import { EmailSendService } from '../services/EmailSendService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export async function resumeEmails() {
    const query = SQL.select()
        .from(SQL.table(Email.table))
        .where(SQL.column('status'), [EmailStatus.Sending, EmailStatus.Queued]);

    const result = await query.fetch();
    const emails = Email.fromRows(result, Email.table);

    for (const email of emails) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Resuming email that has sending status on boot',
        });

        const user = email.userId ? await User.getByID(email.userId) : await User.getSystem();
        if (!user) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Cannot retry sending email because user not found',
            });
            continue;
        }

        const organization = email.organizationId
            ? await Organization.getByID(email.organizationId)
            : null;
        if (organization === undefined) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Cannot retry sending email because organization not found',
            });
            continue;
        }

        try {
            await ContextInstance.startForUser(user, organization, async () => {
                await EmailSendService.resumeSending(email);
            });
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.email.resume_pending',
                logger,
                body: 'Error resuming email',
            });
        }
    }
}
