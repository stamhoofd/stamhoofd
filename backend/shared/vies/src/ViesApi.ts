import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Country } from '@stamhoofd/types/Country';

const logger = logs.getLogger('@stamhoofd/vies');

export class ViesApiStatic {
    private async request(method: 'POST', url: string, content: unknown) {
        const json = JSON.stringify(content);

        logger.emit({ body: 'Sending VIES request', severityNumber: SeverityNumber.DEBUG });

        const response = await fetch(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
            },
            body: json,
            signal: AbortSignal.timeout(5_000),
        });

        if (!response.ok) {
            logger.emit({
                body: 'VIES request returned an error',
                severityNumber: SeverityNumber.WARN,
                attributes: { statusCode: response.status },
            });
            throw new Error(`VIES request failed with status ${response.status}`);
        }

        const data = await response.json();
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
        const { data, response } = await this.request(
            'POST',
            'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
            {
                countryCode: country,
                vatNumber: vatNumber.substring(2),
            },
        );

        if (
            typeof data !== 'object' ||
            data === null ||
            !('valid' in data) ||
            typeof data.valid !== 'boolean'
        ) {
            logger.emit({
                body: 'Invalid VIES response',
                severityNumber: SeverityNumber.ERROR,
                attributes: { statusCode: response.status },
            });
            throw new Error('Invalid response from VIES');
        }

        return data.valid;
    }
}

export const ViesApi = new ViesApiStatic();
