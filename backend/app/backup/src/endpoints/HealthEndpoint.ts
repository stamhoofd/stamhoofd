import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { BackupHealth, getHealth } from '../helpers/backup.js';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { checkReplicaStatus } from '../helpers/replica-status.js';

type Params = Record<string, never>;
type Body = undefined;

class Query extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true })
    key?: string;
}

export class BackupWithReplicationHealth extends BackupHealth {
    @field({ decoder: StringDecoder, nullable: true })
    replicationError: string | null = null;
}

type ResponseBody = BackupWithReplicationHealth;

/**
 * Reports backup freshness, full backup size and, on replicas, replication health.
 * A 200 response does not verify that stored files decrypt or that the binlogs
 * form a continuous sequence from a particular dump. See the backup service's
 * README for recovery checks.
 */
export class HealthEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/health', {});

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

        const baseHealth = getHealth();
        const health = BackupWithReplicationHealth.create({
            ...baseHealth,
        });

        if (STAMHOOFD.IS_REPLICA) {
            try {
                await checkReplicaStatus();
            } catch (e) {
                health.replicationError = e.message;
                health.status = 'error';
            }
        }

        const response = new Response(health);

        if (health.status === 'error') {
            response.status = 503;
        }
        return response;
    }
}
