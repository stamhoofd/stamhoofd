import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { EmailVerificationCode } from '@stamhoofd/models';
import { PollEmailVerificationRequest, PollEmailVerificationResponse } from '@stamhoofd/structures';

import { Context } from '../../helpers/Context.js';
import { VerificationCodeService } from '../../services/VerificationCodeService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PollEmailVerificationRequest;
type ResponseBody = PollEmailVerificationResponse;

export class PollEmailVerificationEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = PollEmailVerificationRequest as Decoder<PollEmailVerificationRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/verify-email/retry', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope({
            willAuthenticate: false,
        });
        const valid = await EmailVerificationCode.poll(
            organization?.id ?? null,
            request.body.token,
        );

        if (valid) {
            VerificationCodeService.resend(organization, request.body.token, request.i18n).catch(
                (error) => {
                    void reportException('backend.auth.resend_email_verification', error);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to resend verification email',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                },
            );
        }

        return new Response(
            PollEmailVerificationResponse.create({
                valid,
            }),
        );
    }
}
