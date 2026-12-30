import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Member } from '@stamhoofd/models';
import type { MembersBlob } from '@stamhoofd/structures';
import { JudicialRecordReviewDecision, JudicialRecordReviewRequest } from '@stamhoofd/structures';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { JudicialRecordEmailService } from '../../../services/judicial-record/JudicialRecordEmailService.js';
import { JudicialRecordService } from '../../../services/judicial-record/JudicialRecordService.js';

type Params = { id: string };
type Query = undefined;
type Body = JudicialRecordReviewRequest;
type ResponseBody = MembersBlob;

/**
 * Reviewing a member's delivered extract. The service decides what is retained.
 *
 * Answers with the member rather than with the decision, because the status the rest of the application reads
 * is derived from the record together with the member's responsibilities and age - so a client that patched
 * only the outcome would have to work out the status it implies, which is exactly the duplication
 * `JudicialRecordStatus` exists to avoid.
 */
export class ReviewMemberJudicialRecordEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    bodyDecoder = JudicialRecordReviewRequest as Decoder<JudicialRecordReviewRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/members/@id/judicial-record/review',
            { id: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        const { user } = await Context.authenticate();

        const member = await Member.getWithRegistrations(request.params.id);

        if (!member || !(await Context.auth.canReviewJudicialRecord(member))) {
            throw Context.auth.memberNotFoundOrNoAccess();
        }

        await JudicialRecordService.review({
            member,
            outcome: request.body.reviewDecision,
            recordId: request.body.recordId,
            comment: request.body.comment,
            reviewer: {
                id: user.id,
                name: user.name ?? user.email,
                email: user.email,
                organizationId: Context.auth.organization?.id ?? null,
            },
        });

        if (request.body.reviewDecision === JudicialRecordReviewDecision.TemporarilyRejected) {
            await JudicialRecordEmailService.sendRejection(member, request.body.comment ?? '');
        }

        return new Response(await AuthenticatedStructures.membersBlob([member]));
    }
}
