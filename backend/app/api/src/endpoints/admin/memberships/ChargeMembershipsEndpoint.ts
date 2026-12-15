import { logs, SeverityNumber } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import { Context } from '../../../helpers/Context.js';
import { MembershipCharger } from '../../../helpers/MembershipCharger.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = Record<string, never>;
type Body = undefined;
type ResponseBody = undefined;

export class ChargeMembershipsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/charge-memberships', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.authenticate();

        if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        if (QueueHandler.isRunning({ queue: 'charge-memberships' })) {
            throw new SimpleError({
                code: 'charge_pending',
                message: 'Charge already pending',
                human: $t('%Cu'),
            });
        }

        QueueHandler.schedule({
            queue: 'charge-memberships',
            handler: async () => {
                await MembershipCharger.charge();
            },
        }).catch((error) => {
            void reportException('backend.membership.charge', error);
            logger.emit({
                body: 'Failed to charge platform memberships',
                severityNumber: SeverityNumber.ERROR,
            });
        });

        return new Response(undefined);
    }
}
