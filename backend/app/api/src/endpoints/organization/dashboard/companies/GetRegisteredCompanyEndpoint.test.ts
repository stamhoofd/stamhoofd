import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { PermissionRoleDetailed, Permissions } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { KboMocker } from '../../../../../tests/helpers/KboMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetRegisteredCompanyEndpoint } from './GetRegisteredCompanyEndpoint.js';

describe('Endpoint.GetRegisteredCompany', () => {
    const endpoint = new GetRegisteredCompanyEndpoint();
    const kbo = new KboMocker();
    const number = '0411905847';

    beforeEach(() => {
        kbo.reset();
        kbo.start();
    });

    afterEach(() => {
        kbo.stop();
    });

    async function createAdmin(
        level = PermissionLevel.Full,
        {
            accessRights = [],
            isOtherOrganization = false,
        }: { accessRights?: AccessRight[]; isOtherOrganization?: boolean } = {},
    ) {
        const userOrganization = await new OrganizationFactory({}).create();
        const organization = isOtherOrganization
            ? await new OrganizationFactory({}).create()
            : userOrganization;
        const role = PermissionRoleDetailed.create({ accessRights });
        userOrganization.privateMeta.roles.push(role);
        await userOrganization.save();
        const user = await new UserFactory({
            organization: userOrganization,
            permissions: Permissions.create({ level, roles: [role] }),
        }).create();
        const token = await SessionService.createSession(user);
        return async (companyNumber: string): Promise<RegisteredCompany> => {
            const request = Request.get({
                path: `/registered-companies/${companyNumber}`,
                host: organization.getApiHost(),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });
            return (await testServer.test(endpoint, request)).body;
        };
    }

    test('An association is returned with its Dutch name', async () => {
        kbo.companies.set(number, {
            legalFormCode: '017',
            names: { fr: 'Voyage spatial', nl: 'Ruimtereis &amp; Caf&#233;' },
            abbreviation: 'RUI',
            hasVATNumber: true,
        });
        const getCompany = await createAdmin();

        const company = await getCompany('BE0411.905.847');

        expect(company).toMatchObject({
            companyNumber: number,
            name: 'Ruimtereis & Café',
            fullName: 'Ruimtereis & Café VZW',
            legalForm: CompanyLegalForm.Association,
            isActive: true,
            hasVATNumber: true,
            updatedAt: new Date('2026-12-22T00:00:00Z'),
        });
        expect(company.address?.toString()).toBe('Demostraat 12 bus 3, 9000 Gent, België');
        // The password itself should never be sent
        expect(kbo.requests[0]).toContain('test-user');
        expect(kbo.requests[0]).not.toContain('test-password');
    });

    test('A stopped company with an unknown legal form is returned', async () => {
        kbo.companies.set(number, {
            legalFormCode: '724',
            names: { fr: 'Syndicat' },
            address: KboMocker.address.replace('REGO', 'NOAD'),
            status: 'ST',
        });
        const getCompany = await createAdmin();

        expect(await getCompany(number)).toMatchObject({
            name: 'Syndicat',
            legalForm: null,
            address: null,
            isActive: false,
            hasVATNumber: false,
        });
    });

    test.each([
        ['<ns2:HouseNumber>-</ns2:HouseNumber>', 'Demostraat -, 9000 Gent, België'],
        ['', 'Demostraat z/n, 9000 Gent, België'],
        [
            '<ns2:HouseNumber>-</ns2:HouseNumber><ns2:Box>3</ns2:Box>',
            'Demostraat - bus 3, 9000 Gent, België',
        ],
        ['<ns2:Box>3</ns2:Box>', 'Demostraat z/n bus 3, 9000 Gent, België'],
    ])('An address without a house number has a valid number', async (houseNumber, expected) => {
        kbo.companies.set(number, {
            legalFormCode: '017',
            names: { nl: 'Ruimtereis' },
            address: KboMocker.address.replace(
                '<ns2:HouseNumber>12</ns2:HouseNumber><ns2:Box>3</ns2:Box>',
                houseNumber,
            ),
        });
        const getCompany = await createAdmin();

        const { address } = await getCompany(number);
        expect(address?.toString()).toBe(expected);
    });

    test('A municipality is a public body', async () => {
        kbo.companies.set(number, { legalFormCode: '411', names: { nl: 'Demogemeente' } });
        const getCompany = await createAdmin();

        expect((await getCompany(number)).legalForm).toBe(CompanyLegalForm.PublicBody);
    });

    test('A natural person is a sole proprietorship', async () => {
        kbo.companies.set(number, { names: { nl: 'Demo Jan' }, isNaturalPerson: true });
        const getCompany = await createAdmin();

        expect((await getCompany(number)).legalForm).toBe(CompanyLegalForm.SoleProprietorship);
    });

    test('A company that only has an abbreviation in the register has no name', async () => {
        kbo.companies.set(number, { legalFormCode: '017', names: {}, abbreviation: 'RUI' });
        const getCompany = await createAdmin();

        expect((await getCompany(number)).name).toBeNull();
    });

    test('The current directors are returned once', async () => {
        kbo.companies.set(number, {
            legalFormCode: '017',
            names: { nl: 'Ruimtereis' },
            functions: [
                { code: '10002', person: ['Alex', 'Demo'] },
                { code: '10010', person: ['Alex', 'Demo'] },
                { code: '10007', person: ['Sam', 'Demo &amp; Co'] },
                { code: '10002', person: ['Kim', 'Ended'], end: '2024-01-01' },
                { code: '10002', person: ['Kim', 'Removed'], strikingOff: '2025-08-01' },
                { code: '10002', person: ['Kim', 'Inactive'], activeFlag: false },
                // Daily management
                { code: '10004', person: ['Robin', 'Demo'] },
                // Another company
                { code: '10002' },
            ],
        });
        const getCompany = await createAdmin();

        const { directors } = await getCompany(number);
        expect(directors).toMatchObject([
            { firstName: 'Alex', lastName: 'Demo', isChairperson: true },
            { firstName: 'Sam', lastName: 'Demo & Co', isChairperson: false },
        ]);
    });

    test('A number that does not exist is not found', async () => {
        const getCompany = await createAdmin();

        await expect(getCompany(number)).rejects.toThrow(
            STExpect.errorWithCode('company_not_found'),
        );
        expect(kbo.requests).toHaveLength(1);
    });

    test('An invalid number is not looked up, because every lookup is paid', async () => {
        const getCompany = await createAdmin();

        await expect(getCompany('0411905848')).rejects.toThrow(
            STExpect.errorWithCode('company_not_found'),
        );
        expect(kbo.requests).toHaveLength(0);
    });

    test('A failure of the register is reported as unavailable', async () => {
        kbo.isUnavailable = true;
        const getCompany = await createAdmin();

        await expect(getCompany(number)).rejects.toThrow(
            STExpect.errorWithCode('company_register_unavailable'),
        );
    });

    test('Nothing is looked up without credentials', async () => {
        TestUtils.setEnvironment('KBO_USERNAME', undefined);
        const getCompany = await createAdmin();

        await expect(getCompany(number)).rejects.toThrow(
            STExpect.errorWithCode('company_register_unavailable'),
        );
        expect(kbo.requests).toHaveLength(0);
    });

    test('An organization can only look up a limited number of companies', async () => {
        kbo.companies.set(number, { legalFormCode: '017', names: { nl: 'Ruimtereis' } });
        const getCompany = await createAdmin();
        for (let i = 0; i < 30; i++) {
            await getCompany(number);
        }

        await expect(getCompany(number)).rejects.toThrow(STExpect.errorWithCode('rate_limit'));
        expect(kbo.requests).toHaveLength(30);
    });

    test.each(['125', '325'])(
        'An international association (%s) is an IVZW',
        async (legalFormCode) => {
            kbo.companies.set(number, { legalFormCode, names: { nl: 'Ruimtereis' } });
            const getCompany = await createAdmin();

            expect(await getCompany(number)).toMatchObject({
                name: 'Ruimtereis IVZW',
                fullName: 'Ruimtereis IVZW',
                legalForm: CompanyLegalForm.Association,
            });
        },
    );

    test.each([AccessRight.OrganizationFinanceDirector, AccessRight.OrganizationManagePayments])(
        'A user with only the access right %s can look up a company',
        async (accessRight) => {
            kbo.companies.set(number, { legalFormCode: '017', names: { nl: 'Ruimtereis' } });
            const getCompany = await createAdmin(PermissionLevel.None, {
                accessRights: [accessRight],
            });

            expect((await getCompany(number)).name).toBe('Ruimtereis');
        },
    );

    test('An administrator of another organization can not look up a company', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const getCompany = await createAdmin(PermissionLevel.Full, { isOtherOrganization: true });

        await expect(getCompany(number)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
        expect(kbo.requests).toHaveLength(0);
    });

    test('A user who can not change the companies can not look them up', async () => {
        const getCompany = await createAdmin(PermissionLevel.Write);

        await expect(getCompany(number)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
        expect(kbo.requests).toHaveLength(0);
    });
});
