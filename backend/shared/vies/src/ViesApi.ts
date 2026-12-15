import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Country } from '@stamhoofd/types/Country';
import { setTimeout as sleep } from 'node:timers/promises';

const logger = logs.getLogger('@stamhoofd/vies');

const MaxRequestMs = 5_000;

// Only retry when at least this much time is left for the request itself
const MinRequestMs = 1_000;

const KnownErrorCodes = new Set(['INVALID_INPUT', 'MS_MAX_CONCURRENT_REQ']);

function getErrorCodes(data: unknown): string[] {
    if (
        typeof data !== 'object' ||
        data === null ||
        !('errorWrappers' in data) ||
        !Array.isArray(data.errorWrappers)
    ) {
        return [];
    }
    return data.errorWrappers.flatMap((wrapper: unknown) =>
        typeof wrapper === 'object' &&
        wrapper !== null &&
        'error' in wrapper &&
        typeof wrapper.error === 'string' &&
        KnownErrorCodes.has(wrapper.error)
            ? [wrapper.error]
            : [],
    );
}

export class ViesApiStatic {
    private readonly retryDelaysMs: number[];
    private readonly maxDurationMs: number;

    constructor({
        retryDelaysMs = [1_000, 2_000, 3_000, 3_000],
        maxDurationMs = 15_000,
    }: { retryDelaysMs?: number[]; maxDurationMs?: number } = {}) {
        this.retryDelaysMs = retryDelaysMs;
        this.maxDurationMs = maxDurationMs;
    }

    private async request(method: 'POST', url: string, content: unknown, timeoutMs: number) {
        const json = JSON.stringify(content);

        logger.emit({ body: 'Sending VIES request', severityNumber: SeverityNumber.DEBUG });

        const response = await fetch(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
            },
            body: json,
            signal: AbortSignal.timeout(timeoutMs),
        });

        if (!response.ok) {
            logger.emit({
                body: 'VIES request returned an error',
                severityNumber: SeverityNumber.WARN,
                attributes: { statusCode: response.status },
            });
            throw new Error(`VIES request failed with status ${response.status}`);
        }

        const data: unknown = await response.json().catch((error: unknown) => {
            if (error instanceof SyntaxError) {
                throw new Error('Invalid response from VIES');
            }
            throw error;
        });
        logger.emit({
            body: 'VIES request completed',
            severityNumber: SeverityNumber.DEBUG,
            attributes: { statusCode: response.status },
        });
        return {
            data,
            response,
        };
    }

    async checkVATNumber(country: Country, vatNumber: string): Promise<boolean> {
        const deadline = Date.now() + this.maxDurationMs;

        for (let attempt = 0; ; attempt++) {
            // Timers can fire late, so the time left after waiting for a retry can already be gone
            const timeoutMs = Math.min(MaxRequestMs, deadline - Date.now());
            if (timeoutMs <= 0) {
                throw new Error('VIES check exceeded its maximum duration');
            }

            const { data, response } = await this.request(
                'POST',
                'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
                {
                    countryCode: country,
                    vatNumber: vatNumber.substring(2),
                },
                timeoutMs,
            );

            if (
                typeof data === 'object' &&
                data !== null &&
                'valid' in data &&
                typeof data.valid === 'boolean'
            ) {
                return data.valid;
            }

            const errorCodes = getErrorCodes(data);
            const retryDelay = this.retryDelaysMs[attempt];

            // VIES limits the concurrent requests per member state for all its users together
            if (
                errorCodes.includes('MS_MAX_CONCURRENT_REQ') &&
                retryDelay !== undefined &&
                Date.now() + retryDelay + MinRequestMs <= deadline
            ) {
                logger.emit({
                    body: 'VIES reported too many concurrent requests, retrying',
                    severityNumber: SeverityNumber.WARN,
                    attributes: { retry: attempt + 1 },
                });
                await sleep(retryDelay);
                continue;
            }

            logger.emit({
                body: 'Invalid VIES response',
                severityNumber: SeverityNumber.ERROR,
                attributes: { statusCode: response.status, errorCodes: errorCodes.join(', ') },
            });
            throw new Error(
                errorCodes.length > 0
                    ? `VIES error: ${errorCodes.join(', ')}`
                    : 'Invalid response from VIES',
            );
        }
    }
}

export const ViesApi = new ViesApiStatic();
