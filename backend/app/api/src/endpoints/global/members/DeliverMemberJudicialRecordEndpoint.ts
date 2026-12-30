import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Member, RateLimiter } from '@stamhoofd/models';
import { JudicialRecordDeliveryResponse } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import formidable, { errors as formidableErrors } from 'formidable';
import { Writable } from 'node:stream';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { JudicialRecordService } from '../../../services/judicial-record/JudicialRecordService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = JudicialRecordDeliveryResponse;

/** Only bounds what we are willing to read from the request: the verification has its own, smaller cap on the document it accepts. */
export const MAXIMUM_UPLOAD_SIZE = 5 * 1024 * 1024;

export const judicialRecordMemberLimiter = new RateLimiter({
    limits: [
        {
            limit: 10,
            duration: 60 * 60 * 1000,
        },
        {
            limit: 20,
            duration: 24 * 60 * 60 * 1000,
        },
    ],
});

export const judicialRecordUserLimiter = new RateLimiter({
    limits: [
        {
            limit: 30,
            duration: 60 * 60 * 1000,
        },
        {
            limit: 60,
            duration: 24 * 60 * 60 * 1000,
        },
    ],
});

export class DeliverMemberJudicialRecordEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/members/@id/judicial-record', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        const { user } = await Context.authenticate();

        // With registrations, because an administrator's access to this member can come from a group they
        // are registered in rather than from the organization they belong to, and the answer carries the
        // member as the client reads them.
        const member = await Member.getWithRegistrations(request.params.id);

        if (!member || !(await Context.auth.canDeliverJudicialRecordFor(member))) {
            throw Context.auth.memberNotFoundOrNoAccess();
        }

        this.trackLimits(user.id, member.id);

        const status = await JudicialRecordService.deliver(member, await this.parseForm(request));

        return new Response(
            JudicialRecordDeliveryResponse.create({
                status,
                members: await AuthenticatedStructures.membersBlob([member]),
            }),
        );
    }

    private trackLimits(userId: string, memberId: string) {
        // Narrowest limit first: a delivery the member's own limit already refuses must not spend
        // the budget of the account, which is shared with its other members.
        try {
            judicialRecordMemberLimiter.track(memberId, 1);
            judicialRecordUserLimiter.track(userId, 1);
        } catch (error) {
            throw new SimpleError({
                code: 'too_many_requests',
                message: 'Too many judicial record deliveries',
                human: $t('%aAv'),
                statusCode: 429,
            });
        }
    }

    /** The uploaded document. Kept in memory: an extract is never written to a disk unencrypted. */
    private async parseForm(request: DecodedRequest<Params, Query, Body>): Promise<Buffer> {
        const incoming = request.request.request;

        if (!incoming) {
            throw new Error('Not supported without real request');
        }

        // Formidable has no parser for anything else and fails with an unhelpful stream error.
        if (!incoming.headers['content-type']?.startsWith('multipart/form-data')) {
            throw this.missingFile();
        }

        const chunks: Buffer[] = [];

        const form = formidable({
            fileWriteStreamHandler: () =>
                new Writable({
                    write(chunk: Buffer, _encoding, callback) {
                        chunks.push(chunk);
                        callback();
                    },
                }),
            maxFileSize: MAXIMUM_UPLOAD_SIZE,
            maxFields: 1,
            maxFiles: 1,
        });

        return await new Promise((resolve, reject) => {
            form.parse(incoming, (error, _fields, files) => {
                if (error) {
                    reject(this.formError(error));
                    return;
                }

                if (!files.file?.[0]) {
                    reject(this.missingFile());
                    return;
                }

                resolve(Buffer.concat(chunks));
            });
        });
    }

    private missingFile(): SimpleError {
        return new SimpleError({
            code: 'missing_field',
            message: 'Missing file',
            human: $t('%aC4'),
            field: 'file',
            statusCode: 400,
        });
    }

    /** Every way the body can fail to hold a document is the client's mistake, so none of them is a 500. */
    private formError(error: unknown): unknown {
        const code =
            typeof error === 'object' && error !== null && 'code' in error ? error.code : null;

        if (
            code === formidableErrors.biggerThanMaxFileSize ||
            code === formidableErrors.biggerThanTotalMaxFileSize
        ) {
            return new SimpleError({
                code: 'file_too_large',
                message: 'The uploaded file is too large',
                human: $t('%aBM'),
                field: 'file',
                statusCode: 400,
            });
        }

        if (
            code === formidableErrors.maxFieldsExceeded ||
            code === formidableErrors.maxFieldsSizeExceeded ||
            code === formidableErrors.maxFilesExceeded
        ) {
            return new SimpleError({
                code: 'invalid_field',
                message: 'The request holds more than the one document that was asked for',
                human: $t('%aDQ'),
                field: 'file',
                statusCode: 400,
            });
        }

        if (
            code === formidableErrors.missingMultipartBoundary ||
            code === formidableErrors.malformedMultipart ||
            code === formidableErrors.unknownTransferEncoding ||
            code === formidableErrors.noEmptyFiles
        ) {
            return this.missingFile();
        }

        return error;
    }
}
