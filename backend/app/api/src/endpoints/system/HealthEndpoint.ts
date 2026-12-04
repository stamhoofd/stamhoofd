import { SpanStatusCode, trace } from '@opentelemetry/api';
import { ArrayDecoder, AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { CpuService } from '@stamhoofd/logging/CpuService';
import { MemoryService } from '@stamhoofd/logging/MemoryService';
import { StartupHealthService } from '../../services/StartupHealthService.js';

const tracer = trace.getTracer('@stamhoofd/backend');

type Params = Record<string, never>;
type Body = undefined;

class Query extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true })
    key?: string;
}

export class ResponseBody extends AutoEncoder {
    @field({ decoder: StringDecoder })
    status: 'ok' | 'error';

    @field({ decoder: new ArrayDecoder(StringDecoder), optional: true })
    errors?: string[];
}

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class HealthEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        if (!STAMHOOFD.HEALTH_ACCESS_KEY) {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/health', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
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

        return tracer.startActiveSpan('api.health.check', (span) => {
            try {
                const errors = [...StartupHealthService.getErrors()];

                if (CpuService.getAverage(60) > 80) {
                    errors.push('CPU usage is too high');
                }

                errors.push(...MemoryService.getErrors());

                const health = ResponseBody.create({
                    status: errors.length > 0 ? 'error' : 'ok',
                    errors: errors.length > 0 ? errors : undefined,
                });
                if (health.status === 'error') span.setStatus({ code: SpanStatusCode.ERROR });
                return new Response(health, health.status === 'error' ? 503 : 200);
            } catch (error) {
                span.setStatus({ code: SpanStatusCode.ERROR });
                throw error;
            } finally {
                span.end();
            }
        });
    }
}
