import { Request } from '@stamhoofd/node-endpoints';
import { UitpasSocialTariffStatus } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initUitpasApi } from '../../../../tests/init/index.js';
import { uitpasNumberIPLimiter } from '../../../services/uitpas/uitpasNumberLimiter.js';
import { GetUitpasNumberDetailsEndpoint } from './GetUitpasNumberDetailsEndpoint.js';

describe('Endpoint.GetUitpasNumberDetails', () => {
    const endpoint = new GetUitpasNumberDetailsEndpoint();

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test('Invalid UiTPAS numbers are rejected before calling UiTPAS', async () => {
        const r = Request.buildJson('GET', '/uitpas/details', undefined, undefined);
        r.query = { uitpasNumbers: JSON.stringify(['../organizers?x=1']) };

        await expect(testServer.test(endpoint, r)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_uitpas_number', field: 'uitpasNumbers.0' }),
        );
    });

    test('Returns the social tariff without its end date, for a limited amount of numbers', async () => {
        initUitpasApi();
        uitpasNumberIPLimiter.reset();
        const get = async () => {
            const r = Request.buildJson('GET', '/uitpas/details', undefined, undefined);
            r.query = { uitpasNumbers: JSON.stringify(['0900011354819']) };
            return await testServer.test(endpoint, r);
        };
        const ip = Request.buildJson('GET', '/uitpas/details', undefined, undefined).getIP();
        uitpasNumberIPLimiter.track(ip, 399);

        const { body } = await get();
        expect(body[0].socialTariff).toMatchObject({
            status: UitpasSocialTariffStatus.Active,
            endDate: null,
        });
        await expect(get()).rejects.toThrow(STExpect.errorWithCode('rate_limit'));
        uitpasNumberIPLimiter.reset();
    });
});
