import { logs } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { EmailVerificationCode, RateLimiter } from '@stamhoofd/models';
import { PollEmailVerificationRequest, PollEmailVerificationResponse } from '@stamhoofd/structures';

import { Context } from '../../helpers/Context.js';
import { VerificationCodeService } from '../../services/VerificationCodeService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PollEmailVerificationRequest;
type ResponseBody = PollEmailVerificationResponse;

/**
 * Every call resends the verification email, so cap it per token and per address.
 */
export const retryEmailVerificationTokenLimiter = new RateLimiter({
    limits: [
        {
            limit: 3,
            duration: 10 * 60 * 1000,
        },
        {
            limit: 10,
            duration: 60 * 60 * 1000,
        },
    ],
});

/** A school or event shares one address, so this is as high as the limit of /verify-email. */
export const retryEmailVerificationIPLimiter = new RateLimiter({
    limits: [
        {
            limit: 60,
            duration: 15 * 60 * 1000,
        },
        {
            limit: 200,
            duration: 60 * 60 * 1000,
        },
    ],
});

export class RetryEmailVerificationEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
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

        retryEmailVerificationIPLimiter.track(request.request.getIP());
        retryEmailVerificationTokenLimiter.track(request.body.token);

        const valid = await EmailVerificationCode.poll(
            organization?.id ?? null,
            request.body.token,
        );

        if (valid) {
            VerificationCodeService.resend(organization, request.body.token, request.i18n).catch(
                (error) => {
                    void reportException({
                        error,
                        boundary: 'backend.auth.resend_email_verification',
                        logger,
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
