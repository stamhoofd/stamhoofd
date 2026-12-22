import { Email } from '@stamhoofd/models';
import type { EmailRecipient, LimitedFilteredRequest } from '@stamhoofd/structures';
import { PaginatedResponse } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { GetMembersEndpoint } from '../endpoints/global/members/GetMembersEndpoint.js';
import { Context } from '../helpers/Context.js';
import { JudicialRecordEmailService } from '../services/judicial-record/JudicialRecordEmailService.js';

Email.recipientLoaders.set(EmailRecipientFilterType.JudicialRecordMembers, {
    fetch: async (query: LimitedFilteredRequest) => {
        const result = await GetMembersEndpoint.buildData(query);
        const recipients: EmailRecipient[] = [];

        for (const member of result.results.members) {
            recipients.push(
                ...(await JudicialRecordEmailService.getRecipients(
                    member,
                    Context.organization ?? null,
                )),
            );
        }

        return new PaginatedResponse({ results: recipients, next: result.next });
    },

    count: async (query: LimitedFilteredRequest) => {
        const q = await GetMembersEndpoint.buildQuery(query);
        return await q.count();
    },
});
