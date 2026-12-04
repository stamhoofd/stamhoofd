import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Email } from '@stamhoofd/email';
import { RegisterCode, UsedRegisterCode } from '@stamhoofd/models';

import { Context } from '../../../../helpers/Context.js';
import { ReferralService } from '../../../../services/ReferralService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type ResponseBody = undefined;

class Body extends AutoEncoder {
    @field({ decoder: StringDecoder })
    registerCode: string;
}

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class ApplyRegisterCodeEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = Body as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/billing/register-code', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        let code = request.body.registerCode;

        if (code.startsWith('https:')) {
            try {
                const url = new URL(code);
                const codeParam = url.searchParams.get('code');
                if (codeParam) {
                    code = codeParam;
                }
            } catch (error) {
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Invalid register code URL',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }

        const { models, emails } = await ReferralService.markUsed(organization, code);

        for (const model of models) {
            await model.save();
        }

        for (const email of emails) {
            Email.send({
                ...email,
                from: Email.getQuickFromEmail(organization.address.country),
            });
        }

        if (organization.meta.packages.isPaid) {
            // Already bought something: apply credit to other organization immediately
            const code = await UsedRegisterCode.getFor(organization.id);
            if (code && !code.balanceItemId) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Rewarding register code for payment',
                });

                // Deze code werd nog niet beloond
                await ReferralService.reward(code);
            }
        }

        return new Response(undefined);
    }
}
