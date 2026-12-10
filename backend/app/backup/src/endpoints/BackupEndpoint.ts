import { logs, SeverityNumber } from '@opentelemetry/api';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { backup } from '../helpers/backup.js';

const logger = logs.getLogger('@stamhoofd/backend-backup');

type Params = Record<string, never>;
type Body = undefined;

class Query extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true })
    key?: string;
}

type ResponseBody = string;

/** Schedule a manual full backup and acknowledge it before the upload finishes. */
export class BackupEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/backup', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        if (!STAMHOOFD.HEALTH_ACCESS_KEY) {
            throw new SimpleError({
                code: 'unauthorized',
                message: 'Unauthorized',
                statusCode: 401,
            });
        }

        if (STAMHOOFD.HEALTH_ACCESS_KEY && request.query.key !== STAMHOOFD.HEALTH_ACCESS_KEY) {
            throw new SimpleError({
                code: 'unauthorized',
                message: 'Unauthorized',
                statusCode: 401,
            });
        }

        void backup().catch((error: unknown) => {
            void reportException('backend.backup.manual', error);
            logger.emit({
                eventName: 'worker.failed',
                severityNumber: SeverityNumber.ERROR,
                body: 'Backup failed',
                attributes: { worker: 'backup', errorType: errorDiagnostics(error).errorType },
            });
        });

        const response = new Response('Scheduled backup');
        response.status = 201;
        return response;
    }
}
