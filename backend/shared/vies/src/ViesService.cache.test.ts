import { ViesCachedResult } from '@stamhoofd/models/models/ViesCachedResult.js';
import { Address, Company } from '@stamhoofd/structures';
import { STExpect } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import nock from 'nock';
import { ViesService } from './ViesService.js';

const VIES_HOST = 'https://ec.europa.eu';
const VIES_PATH = '/taxation_customs/vies/rest-api/check-vat-number';
const VAT_NUMBER = 'BE0411905847';
const NOW = new Date('2026-08-18T12:00:00.000Z');
const THREE_MONTHS_AGO = new Date('2026-05-18T12:00:00.000Z');
const OVER_THREE_MONTHS_AGO = new Date('2026-05-17T12:00:00.000Z');
const EIGHT_MONTHS_AGO = new Date('2025-12-18T12:00:00.000Z');
const OVER_EIGHT_MONTHS_AGO = new Date('2025-12-17T12:00:00.000Z');

describe('ViesService cache', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    function mockVies(response: unknown, statusCode = 200) {
        return nock(VIES_HOST)
            .post(VIES_PATH)
            .reply(statusCode, response as nock.Body);
    }

    async function cache(result: boolean, checkedAt: Date) {
        await ViesCachedResult.saveResult(VAT_NUMBER, result, checkedAt);
    }

    test('returns a fresh cached valid result without contacting VIES', async () => {
        await cache(true, THREE_MONTHS_AGO);
        const scope = mockVies({ valid: false });

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).resolves.toBe(
            VAT_NUMBER,
        );
        expect(scope.isDone()).toBe(false);
    });

    test('returns a fresh cached invalid result without contacting VIES', async () => {
        await cache(false, THREE_MONTHS_AGO);
        const scope = mockVies({ valid: true });

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }),
        );
        expect(scope.isDone()).toBe(false);
    });

    describe('with returnCacheWithoutChecking disabled', () => {
        const options = { returnCacheWithoutChecking: false };

        test.each([true, false])(
            'asks VIES first when the fresh cached result is %s',
            async (result) => {
                await cache(result, THREE_MONTHS_AGO);
                mockVies({ valid: !result });

                const check = ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER, options);
                if (result) {
                    await expect(check).rejects.toThrow(
                        STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }),
                    );
                } else {
                    await expect(check).resolves.toBe(VAT_NUMBER);
                }
                expect(await ViesCachedResult.getByID(VAT_NUMBER)).toMatchObject({
                    result: !result,
                });
            },
        );

        test.each([true, false])(
            'falls back to the cached result (%s) when VIES is unavailable',
            async (result) => {
                await cache(result, THREE_MONTHS_AGO);
                mockVies({ message: 'Internal Server Error' }, 500);

                const check = ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER, options);
                if (result) {
                    await expect(check).resolves.toBe(VAT_NUMBER);
                } else {
                    await expect(check).rejects.toThrow(
                        STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }),
                    );
                }
            },
        );
    });

    test('stores a successful valid API result with the cleaned VAT number', async () => {
        mockVies({ valid: true });

        await expect(ViesService.checkVATNumber(Country.Belgium, 'BE 0411.905.847')).resolves.toBe(
            VAT_NUMBER,
        );

        const cached = await ViesCachedResult.getByID(VAT_NUMBER);
        expect(cached).toMatchObject({
            VATNumber: VAT_NUMBER,
            result: true,
            checkedAt: NOW,
        });
    });

    test('stores a successful invalid API result with the cleaned VAT number', async () => {
        mockVies({ valid: false });

        await expect(
            ViesService.checkVATNumber(Country.Belgium, 'BE 0411.905.847'),
        ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }));

        const cached = await ViesCachedResult.getByID(VAT_NUMBER);
        expect(cached).toMatchObject({
            VATNumber: VAT_NUMBER,
            result: false,
            checkedAt: NOW,
        });
    });

    test('refreshes a result older than three months', async () => {
        await cache(true, OVER_THREE_MONTHS_AGO);
        const scope = mockVies({ valid: false });

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }),
        );
        expect(scope.isDone()).toBe(true);
        expect(await ViesCachedResult.getByID(VAT_NUMBER)).toMatchObject({
            result: false,
            checkedAt: NOW,
        });
    });

    test('falls back to a stale cached valid result when VIES is unavailable', async () => {
        const checkedAt = OVER_THREE_MONTHS_AGO;
        await cache(true, checkedAt);
        mockVies({ message: 'Internal Server Error' }, 500);

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).resolves.toBe(
            VAT_NUMBER,
        );
        expect(await ViesCachedResult.getByID(VAT_NUMBER)).toMatchObject({
            result: true,
            checkedAt,
        });
    });

    test('falls back to a stale cached invalid result when VIES is unavailable', async () => {
        await cache(false, OVER_THREE_MONTHS_AGO);
        mockVies({ message: 'Internal Server Error' }, 500);

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }),
        );
    });

    test('throws when VIES is unavailable and no cached result exists', async () => {
        mockVies({ message: 'Internal Server Error' }, 500);

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).rejects.toThrow(
            STExpect.simpleError({ code: 'service_unavailable', field: 'VATNumber' }),
        );
    });

    test('falls back to a cached result of exactly eight months old when VIES is unavailable', async () => {
        await cache(true, EIGHT_MONTHS_AGO);
        mockVies({ message: 'Internal Server Error' }, 500);

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).resolves.toBe(
            VAT_NUMBER,
        );
    });

    test('counts months up to the end of a shorter month', async () => {
        // Eight months before 31 October is 28 February, so 1 March is less than eight months ago
        vi.setSystemTime(new Date('2026-10-31T12:00:00.000Z'));
        await cache(true, new Date('2026-03-01T12:00:00.000Z'));
        mockVies({ message: 'Internal Server Error' }, 500);

        await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).resolves.toBe(
            VAT_NUMBER,
        );
    });

    test.each([true, false])(
        'throws when VIES is unavailable and the cached result (%s) is older than eight months',
        async (result) => {
            await cache(result, OVER_EIGHT_MONTHS_AGO);
            mockVies({ message: 'Internal Server Error' }, 500);

            await expect(ViesService.checkVATNumber(Country.Belgium, VAT_NUMBER)).rejects.toThrow(
                STExpect.simpleError({ code: 'service_unavailable', field: 'VATNumber' }),
            );
        },
    );

    describe('checkCompanyNumber', () => {
        test('throws when VIES is unavailable and no cached result exists', async () => {
            mockVies({ message: 'Internal Server Error' }, 500);

            await expect(
                ViesService.checkCompanyNumber(Country.Belgium, '0411905847'),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'service_unavailable', field: 'VATNumber' }),
            );
        });

        test('falls back to a stale cached valid result when VIES is unavailable', async () => {
            await cache(true, OVER_THREE_MONTHS_AGO);
            mockVies({ message: 'Internal Server Error' }, 500);

            await expect(
                ViesService.checkCompanyNumber(Country.Belgium, '0411905847'),
            ).resolves.toEqual({
                companyNumber: '0411905847',
                VATNumber: VAT_NUMBER,
            });
        });

        test('returns a fresh cached invalid result without contacting VIES', async () => {
            await cache(false, THREE_MONTHS_AGO);
            const scope = mockVies({ valid: true });

            await expect(
                ViesService.checkCompanyNumber(Country.Belgium, '0411905847'),
            ).resolves.toEqual({
                companyNumber: '0411905847',
                VATNumber: null,
            });
            expect(scope.isDone()).toBe(false);
        });

        test('falls back to a stale cached invalid result when VIES is unavailable', async () => {
            await cache(false, OVER_THREE_MONTHS_AGO);
            mockVies({ message: 'Internal Server Error' }, 500);

            await expect(
                ViesService.checkCompanyNumber(Country.Belgium, '0411905847'),
            ).resolves.toEqual({
                companyNumber: '0411905847',
                VATNumber: null,
            });
        });
    });

    describe('checkCompany', () => {
        // The billing details in the dashboard only ask the company number of a Belgian company
        const company = Company.create({
            name: 'Test company',
            companyNumber: '0411905847',
            address: Address.createDefault(Country.Belgium),
        });
        // The billing details of an organization
        const settings = {
            returnCacheWithoutChecking: false,
            allowCompanyNumberWhenViesUnavailable: true,
            convertVATNumberToCompanyNumberWhenNotLiable: true,
        };
        const numberPatch = () => Company.patch({ companyNumber: '0411905847', VATNumber: null });

        test('asks VIES again for a company number in the patch when the cached result is invalid', async () => {
            await cache(false, THREE_MONTHS_AGO);
            mockVies({ valid: true });

            const patch = numberPatch();
            await ViesService.checkCompany(company.patch(patch), patch, settings);
            expect(patch.VATNumber).toBe(VAT_NUMBER);
        });

        test.each([null, THREE_MONTHS_AGO, OVER_EIGHT_MONTHS_AGO])(
            'saves a company number without VAT number when VIES is unavailable (invalid result cached at %s)',
            async (checkedAt) => {
                if (checkedAt) {
                    await cache(false, checkedAt);
                }
                mockVies({ message: 'Internal Server Error' }, 500);

                const patch = numberPatch();
                await ViesService.checkCompany(company.patch(patch), patch, settings);
                expect(patch).toMatchObject({ companyNumber: '0411905847', VATNumber: null });
            },
        );

        test.each([
            { name: 'Other name' },
            { companyNumber: '0411905847', VATNumber: null },
            { VATNumber: 'BE 0411.905.847' },
        ])('uses the cached valid result when VIES is unavailable with patch %o', async (data) => {
            await cache(true, OVER_THREE_MONTHS_AGO);
            mockVies({ message: 'Internal Server Error' }, 500);

            const saved = company.patch({ VATNumber: VAT_NUMBER });
            const patch = Company.patch(data);
            await ViesService.checkCompany(saved.patch(patch), patch, settings);
            expect(patch).toMatchObject({ companyNumber: '0411905847', VATNumber: VAT_NUMBER });
        });

        test.each([
            // Changed something else, while the saved VAT number is no longer valid
            { saved: VAT_NUMBER, data: { name: 'Other name' } },
            { saved: null, data: { VATNumber: VAT_NUMBER } },
            { saved: null, data: { VATNumber: ' BE 0411.905.847' } },
        ])(
            'only keeps the company number when VIES refuses a Belgian VAT number: %o',
            async ({ saved, data }) => {
                await cache(true, THREE_MONTHS_AGO);
                mockVies({ valid: false });

                const patch = Company.patch(data);
                const patched = company.patch({ VATNumber: saved }).patch(patch);
                await ViesService.checkCompany(patched, patch, settings);
                expect(patch).toMatchObject({ companyNumber: '0411905847', VATNumber: null });
                expect(patched).toMatchObject({ companyNumber: '0411905847', VATNumber: null });
            },
        );

        test('refuses a Belgian VAT number with a typo', async () => {
            const patch = Company.patch({ VATNumber: 'BE0411905848' });
            await expect(
                ViesService.checkCompany(company.patch(patch), patch, settings),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }));
        });

        test('refuses a Belgian VAT number that is not liable for VAT by default, like in a checkout', async () => {
            mockVies({ valid: false });

            await expect(
                ViesService.checkCompany(company.patch({ VATNumber: VAT_NUMBER })),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }));
        });

        test('keeps refusing other changes when VIES is unavailable and the saved VAT number has no cached result', async () => {
            mockVies({ message: 'Internal Server Error' }, 500);

            const saved = company.patch({ VATNumber: VAT_NUMBER });
            const patch = Company.patch({ name: 'Other name' });
            await expect(
                ViesService.checkCompany(saved.patch(patch), patch, settings),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'service_unavailable', field: 'VATNumber' }),
            );
        });

        test('refuses other changes when a saved Dutch VAT number is no longer valid', async () => {
            mockVies({ valid: false });

            const saved = company.patch({
                companyNumber: '30182851',
                VATNumber: 'NL301828519B01',
                address: Address.createDefault(Country.Netherlands),
            });
            const patch = Company.patch({ name: 'Other name' });
            await expect(
                ViesService.checkCompany(saved.patch(patch), patch, settings),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'VATNumber' }));
        });

        test('only keeps the company number for a VAT number with a cached invalid result when VIES is unavailable', async () => {
            await cache(false, THREE_MONTHS_AGO);
            mockVies({ message: 'Internal Server Error' }, 500);

            const patch = Company.patch({ VATNumber: VAT_NUMBER });
            await ViesService.checkCompany(company.patch(patch), patch, settings);
            expect(patch).toMatchObject({ companyNumber: '0411905847', VATNumber: null });
        });

        test('throws that VIES is unavailable for a new VAT number without cached result', async () => {
            mockVies({ message: 'Internal Server Error' }, 500);

            const patch = Company.patch({ VATNumber: VAT_NUMBER });
            await expect(
                ViesService.checkCompany(company.patch(patch), patch, settings),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'service_unavailable', field: 'VATNumber' }),
            );
        });

        test('throws for a full company without cached result when VIES is unavailable, like on an invoice', async () => {
            mockVies({ message: 'Internal Server Error' }, 500);

            await expect(
                ViesService.checkCompany(company.clone(), null, { alwaysValidatePeppolId: true }),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'service_unavailable', field: 'VATNumber' }),
            );
        });

        test('uses a cached invalid result for a full company, like on an invoice', async () => {
            await cache(false, OVER_THREE_MONTHS_AGO);
            mockVies({ message: 'Internal Server Error' }, 500);

            const customer = company.clone();
            await ViesService.checkCompany(customer, null, { alwaysValidatePeppolId: true });
            expect(customer.VATNumber).toBeNull();
        });
    });
});
