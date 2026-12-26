import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Email, Organization, Platform, User } from '@stamhoofd/models';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    EmailRecipientFilter,
    EmailRecipientSubfilter,
    EmailTemplateType,
    hasJudicialRecordFeature,
    JudicialRecordStatus,
    mergeFilters,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { ContextInstance } from '../helpers/Context.js';
import { getDefaultEmailFrom } from '../helpers/EmailBuilder.js';
import { getJudicialRecordMinimumAges } from '../helpers/judicialRecordStatus.js';
import { EmailSendService } from '../services/EmailSendService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

registerTenantCron('judicialRecordEmails', judicialRecordEmails);

/**
 * Run every day at 10 AM Belgian time, an acceptable moment to receive an email.
 *
 * Members are not emailed at the moment an extract becomes required, so a wrong setting that is corrected before
 * the next run does not cause any emails.
 */
async function judicialRecordEmails() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    if (Formatter.luxon(now).hour !== 10 && STAMHOOFD.environment !== 'development') {
        return;
    }

    await sendJudicialRecordEmails(now);
    lastRunDate = now.getDate();
}

export async function sendJudicialRecordEmails(now = new Date()) {
    if ((await getJudicialRecordMinimumAges()).size === 0) {
        return;
    }

    const platform = await Platform.getSharedPrivateStruct();

    if (STAMHOOFD.userMode === 'platform' && hasJudicialRecordFeature({ platform })) {
        await sendEmails({ organization: null, now });
        return;
    }

    const organizationIds: string[] = [];

    for await (const organization of Organization.select().where('active', 1).limit(100).all()) {
        if (
            !hasJudicialRecordFeature({
                platform,
                organization: organization.getBaseStructureWithPrivateMeta(),
            })
        ) {
            continue;
        }

        if (STAMHOOFD.userMode === 'platform') {
            organizationIds.push(organization.id);
        } else {
            await sendEmails({ organization, now });
        }
    }

    if (organizationIds.length > 0) {
        // Also sent by the platform, but only to the members of the organizations that enabled the feature
        await sendEmails({
            organization: null,
            now,
            scope: {
                responsibilities: { $elemMatch: { organizationId: { $in: organizationIds } } },
            },
        });
    }
}

async function sendEmails({
    organization,
    now,
    scope = null,
}: {
    organization: Organization | null;
    now: Date;
    scope?: StamhoofdFilter;
}) {
    // The end of the day, because a run can start a few minutes earlier than the one a month before
    const monthsAgo = (months: number) =>
        Formatter.luxon(now).minus({ months }).endOf('day').toJSDate();

    await sendTemplate({
        organization,
        type: EmailTemplateType.JudicialRecordRequired,
        filter: mergeFilters([
            scope,
            { judicialRecordStatus: JudicialRecordStatus.Required },
            {
                $or: [
                    { judicialRecordEmailedAt: null },
                    // The monthly reminders stopped in between, so this is a new request.
                    // E.g. the previous approval expired
                    { judicialRecordEmailedAt: { $lte: monthsAgo(2) } },
                ],
            },
        ]),
    });

    await sendTemplate({
        organization,
        type: EmailTemplateType.JudicialRecordReminder,
        filter: mergeFilters([
            scope,
            {
                $or: [
                    {
                        judicialRecordStatus: JudicialRecordStatus.Required,
                        judicialRecordEmailedAt: { $gt: monthsAgo(2) },
                    },
                    {
                        // Already emailed when the extract was rejected
                        judicialRecordStatus: JudicialRecordStatus.TemporarilyRejected,
                        judicialRecordReviewedAt: { $lte: monthsAgo(1) },
                    },
                ],
            },
            {
                $or: [
                    { judicialRecordEmailedAt: null },
                    { judicialRecordEmailedAt: { $lte: monthsAgo(1) } },
                ],
            },
        ]),
    });
}

async function sendTemplate({
    organization,
    type,
    filter,
}: {
    organization: Organization | null;
    type: EmailTemplateType;
    filter: StamhoofdFilter;
}) {
    try {
        const email = new Email();
        email.userId = null; // This is a system e-mail
        email.organizationId = organization?.id ?? null;
        email.emailType = type;
        email.recipientFilter = EmailRecipientFilter.create({
            filters: [
                EmailRecipientSubfilter.create({
                    type: EmailRecipientFilterType.JudicialRecordMembers,
                    filter,
                }),
            ],
        });

        if (!(await email.setFromTemplate(type, { keepTranslations: true }))) {
            throw new Error(`Missing email template: ${type}`);
        }

        const { from, replyTo } = await getDefaultEmailFrom(organization, {
            type: 'transactional',
            template: {},
        });
        const sender = replyTo ?? from;
        email.fromAddress = sender.email;
        email.fromName = sender.name ?? null;

        await ContextInstance.startForUser(await User.getSystem(), organization, async () => {
            await EmailSendService.queueForSending(email, true);
        });
    } catch (error) {
        void reportException({
            error,
            boundary: 'backend.judicial_record_email.send',
            logger,
            body: 'Failed to send judicial record emails',
        });
    }
}
