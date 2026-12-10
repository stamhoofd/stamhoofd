import type { Attributes } from '@opentelemetry/api';
import { DataPointType, type MetricData } from '@opentelemetry/sdk-metrics';
import { startPaymentProviderRequest } from '@stamhoofd/models/helpers/paymentProviderRequest.js';
import axios from 'axios';
import nock from 'nock';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { measurePaymentProviderRequest } from './PaymentProviderMetrics.js';

/** Read attempt counts and their complete label sets from a single scrape. */
async function collectAttempts(
    collect: () => Promise<MetricData[]>,
): Promise<{ attributes: Attributes; count: number }[]> {
    const metric = (await collect()).find(
        ({ descriptor }) => descriptor.name === 'stamhoofd.payment.provider.request.duration',
    );
    if (!metric) return [];
    expect(metric.descriptor.unit).toBe('ms');
    if (metric.dataPointType !== DataPointType.HISTOGRAM) {
        throw new Error('Expected an outbound payment request duration histogram');
    }
    return metric.dataPoints.map(({ attributes, value }) => {
        expect(value.sum).toBeGreaterThanOrEqual(0);
        return { attributes, count: value.count };
    });
}

it('counts a timeout once even when the request subsequently emits another error', async () => {
    await withApplicationMetrics(async (collect) => {
        const finish = startPaymentProviderRequest('payconiq');
        finish?.('timeout');
        finish?.('transport_error');
        expect(await collectAttempts(collect)).toEqual([
            { attributes: { provider: 'payconiq', outcome: 'timeout' }, count: 1 },
        ]);
    });
});

it('groups rejected Axios responses across URLs without recording paths or setup errors', async () => {
    const provider = nock('https://api.mollie.com')
        .get('/v2/settlements')
        .reply(429)
        .get('/v2/settlements/private-id/payments')
        .reply(429);
    await withApplicationMetrics(async (collect) => {
        for (const path of ['/v2/settlements', '/v2/settlements/private-id/payments']) {
            await expect(
                measurePaymentProviderRequest('mollie', () =>
                    axios.get('https://api.mollie.com' + path),
                ),
            ).rejects.toMatchObject({ response: { status: 429 } });
        }
        provider.done();
        const error = new axios.AxiosError('Invalid configuration');
        await expect(
            measurePaymentProviderRequest('mollie', () => Promise.reject(error)),
        ).rejects.toBe(error);
        expect(await collectAttempts(collect)).toEqual([
            { attributes: { provider: 'mollie', outcome: 'rate_limited' }, count: 2 },
        ]);
    });
});
