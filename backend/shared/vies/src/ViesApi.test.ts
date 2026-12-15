import { Country } from '@stamhoofd/types/Country';
import nock from 'nock';
import { ViesApi, ViesApiStatic } from './ViesApi.js';

const VIES_HOST = 'https://ec.europa.eu';
const VIES_PATH = '/taxation_customs/vies/rest-api/check-vat-number';

describe('ViesApi', () => {
    test.each([
        [Country.Belgium, 'BE0411905847', '0411905847'],
        [Country.Netherlands, 'NL301828519B01', '301828519B01'],
    ])(
        'sends %s VAT numbers without the country prefix',
        async (country, VATNumber, requestVATNumber) => {
            let requestBody: unknown;
            nock(VIES_HOST)
                .post(VIES_PATH, (body) => {
                    requestBody = body;
                    return true;
                })
                .reply(200, { valid: true });

            await expect(ViesApi.checkVATNumber(country, VATNumber)).resolves.toBe(true);
            expect(requestBody).toEqual({
                countryCode: country,
                vatNumber: requestVATNumber,
            });
        },
    );

    test('returns an invalid result', async () => {
        nock(VIES_HOST).post(VIES_PATH).reply(200, { valid: false });

        await expect(ViesApi.checkVATNumber(Country.Belgium, 'BE0411905847')).resolves.toBe(false);
    });

    test.each([
        ['an object missing the valid field', { somethingElse: true }],
        ['a JSON string', '"plain string"'],
    ])('rejects %s as a response body', async (_, response) => {
        nock(VIES_HOST).post(VIES_PATH).reply(200, response);

        await expect(ViesApi.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
            'Invalid response from VIES',
        );
    });

    test('rejects an unsuccessful response', async () => {
        nock(VIES_HOST).post(VIES_PATH).reply(500, { message: 'Internal Server Error' });

        await expect(ViesApi.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
            'VIES request failed with status 500',
        );
    });

    test.each([
        ['plain text', 'private-provider-response'],
        ['an error wrapper', { errorWrappers: [{ error: 'private-provider-response' }] }],
    ])('does not expose untrusted VIES error text from %s', async (_, response) => {
        nock(VIES_HOST).post(VIES_PATH).reply(200, response);

        await expect(ViesApi.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
            /^Invalid response from VIES$/,
        );
    });

    test('aborts a request that runs past the maximum duration', async () => {
        const api = new ViesApiStatic({ maxDurationMs: 100 });
        nock(VIES_HOST).post(VIES_PATH).delay(300).reply(200, { valid: true });

        await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
            expect.objectContaining({ name: 'TimeoutError' }),
        );
    });

    test('does not send a request when no time is left', async () => {
        const api = new ViesApiStatic({ maxDurationMs: 0 });
        const scope = nock(VIES_HOST).post(VIES_PATH).reply(200, { valid: true });

        await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
            'VIES check exceeded its maximum duration',
        );
        expect(scope.isDone()).toBe(false);
    });

    describe('when VIES reports too many concurrent requests', () => {
        const busyResponse = {
            actionSucceed: false,
            errorWrappers: [{ error: 'MS_MAX_CONCURRENT_REQ' }],
        };

        test('retries until VIES answers', async () => {
            const api = new ViesApiStatic({ retryDelaysMs: [0, 0, 0] });
            const scope = nock(VIES_HOST)
                .post(VIES_PATH)
                .times(2)
                .reply(200, busyResponse)
                .post(VIES_PATH)
                .reply(200, { valid: true });

            await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).resolves.toBe(true);
            expect(scope.isDone()).toBe(true);
        });

        test('waits before retrying', async () => {
            const api = new ViesApiStatic({ retryDelaysMs: [300] });
            nock(VIES_HOST)
                .post(VIES_PATH)
                .reply(200, busyResponse)
                .post(VIES_PATH)
                .reply(200, { valid: true });

            const start = Date.now();
            await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).resolves.toBe(true);
            expect(Date.now() - start).toBeGreaterThanOrEqual(290);
        });

        test('gives up after four retries', async () => {
            const api = new ViesApiStatic({ retryDelaysMs: [0, 0, 0, 0] });
            const scope = nock(VIES_HOST).post(VIES_PATH).times(5).reply(200, busyResponse);
            const extraRequest = nock(VIES_HOST).post(VIES_PATH).reply(200, { valid: true });

            await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
                'VIES error: MS_MAX_CONCURRENT_REQ',
            );
            expect(scope.isDone()).toBe(true);
            expect(extraRequest.isDone()).toBe(false);
        });

        test('does not retry when no time is left for another request', async () => {
            const api = new ViesApiStatic({ retryDelaysMs: [0, 2_000], maxDurationMs: 2_900 });
            const scope = nock(VIES_HOST).post(VIES_PATH).times(2).reply(200, busyResponse);
            const extraRequest = nock(VIES_HOST).post(VIES_PATH).reply(200, { valid: true });

            await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
                'VIES error: MS_MAX_CONCURRENT_REQ',
            );
            expect(scope.isDone()).toBe(true);
            expect(extraRequest.isDone()).toBe(false);
        });

        test('does not retry other VIES errors', async () => {
            const api = new ViesApiStatic({ retryDelaysMs: [0, 0, 0] });
            nock(VIES_HOST)
                .post(VIES_PATH)
                .reply(200, { actionSucceed: false, errorWrappers: [{ error: 'INVALID_INPUT' }] });
            const retry = nock(VIES_HOST).post(VIES_PATH).reply(200, { valid: true });

            await expect(api.checkVATNumber(Country.Belgium, 'BE0411905847')).rejects.toThrow(
                'VIES error: INVALID_INPUT',
            );
            expect(retry.isDone()).toBe(false);
        });
    });
});
