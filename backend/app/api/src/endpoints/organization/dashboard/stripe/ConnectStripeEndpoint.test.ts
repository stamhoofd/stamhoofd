import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, StripeAccount, UserFactory } from '@stamhoofd/models';
import {
    Address,
    Company,
    PermissionRole,
    PermissionRoleDetailed,
    Permissions,
} from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { StripeMocker } from '../../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { ConnectStripeEndpoint } from './ConnectStripeEndpoint.js';

describe('Endpoint.ConnectStripe', () => {
    const endpoint = new ConnectStripeEndpoint();
    const website = 'https://www.example.com';
    let stripeMocker: StripeMocker;

    beforeAll(() => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();
    });

    afterAll(() => {
        stripeMocker.stop();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'express');
        stripeMocker.reset();
    });

    function createCompany(data: Partial<Company> = {}, country = Country.Belgium) {
        return Company.create({
            name: 'Ruimtereis',
            address: Address.create({
                street: 'Demostraat',
                number: '12',
                postalCode: '9000',
                city: 'Gent',
                country,
            }),
            ...data,
        });
    }

    async function setup(company: Company) {
        const organization = await new OrganizationFactory({}).create();
        organization.meta.companies = [company];
        await organization.save();
        return organization;
    }

    async function connect(
        organization: Organization,
        companyId: string,
        permissions = Permissions.create({ level: PermissionLevel.Full }),
    ) {
        const user = await new UserFactory({
            organization,
            permissions,
        }).create();
        const token = await SessionService.createSession(user);
        const request = Request.buildJson(
            'POST',
            '/stripe/connect',
            organization.getApiHost(),
            ConnectStripeBody.create({ companyId, website }),
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return (await testServer.test(endpoint, request)).body;
    }

    test('A dashboard that does not send any data yet has to update', async () => {
        const organization = await setup(createCompany());
        const request = Request.buildJson('POST', '/stripe/connect', organization.getApiHost());
        request.bodyPromise = Promise.resolve('');

        await expect(testServer.test(endpoint, request)).rejects.toThrow(
            STExpect.simpleError({ code: 'client_update_required' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(0);
    });

    test('An association is filled in at Stripe', async () => {
        const company = createCompany({
            companyNumber: '0411.905.847',
            VATNumber: 'BE0411905847',
            legalForm: CompanyLegalForm.Association,
        });
        const organization = await setup(company);

        const account = await connect(organization, company.id);

        expect(stripeMocker.createdAccounts).toHaveLength(1);
        const [data] = stripeMocker.createdAccounts;
        expect(data).toMatchObject({
            type: 'express',
            country: 'BE',
            business_type: 'non_profit',
            business_profile: { url: website },
            company: {
                name: 'Ruimtereis',
                structure: 'incorporated_non_profit',
                vat_id: 'BE0411905847',
                address: { line1: 'Demostraat 12', city: 'Gent', country: 'BE' },
            },
        });
        // The mocker parses this as a number
        expect(Number(data.company.tax_id)).toBe(411905847);
        expect(await StripeAccount.where({ organizationId: organization.id })).toEqual([
            expect.objectContaining({ id: account.id }),
        ]);
    });

    test.each([
        [CompanyLegalForm.Foundation, 'non_profit', 'incorporated_non_profit'],
        [CompanyLegalForm.PrivateLimitedCompany, 'company', 'private_corporation'],
        [CompanyLegalForm.Cooperative, 'company', 'private_corporation'],
        [CompanyLegalForm.PublicLimitedCompany, 'company', 'public_corporation'],
        [CompanyLegalForm.GeneralPartnership, 'company', 'incorporated_partnership'],
        [CompanyLegalForm.LimitedPartnership, 'company', 'incorporated_partnership'],
        [CompanyLegalForm.CivilPartnership, 'company', 'unincorporated_partnership'],
    ])('A Belgian %s is a %s with structure %s', async (legalForm, businessType, structure) => {
        const company = createCompany({ companyNumber: '0411.905.847', legalForm });
        await connect(await setup(company), company.id);

        const [data] = stripeMocker.createdAccounts;
        expect(data.business_type).toBe(businessType);
        expect(data.company.structure).toBe(structure);
    });

    test.each([
        // Has no legal personality in the Netherlands
        [CompanyLegalForm.GeneralPartnership, 'company', 'unincorporated_partnership'],
        [CompanyLegalForm.ReligiousOrganization, 'non_profit', 'incorporated_non_profit'],
    ])('A Dutch %s is a %s with structure %s', async (legalForm, businessType, structure) => {
        const company = createCompany(
            { companyNumber: '12345678', legalForm },
            Country.Netherlands,
        );
        await connect(await setup(company), company.id);

        const [data] = stripeMocker.createdAccounts;
        expect(data.country).toBe('NL');
        expect(data.business_type).toBe(businessType);
        expect(data.company.structure).toBe(structure);
    });

    test('A company without a company number is an unincorporated association', async () => {
        const company = createCompany();
        await connect(await setup(company), company.id);

        const [data] = stripeMocker.createdAccounts;
        expect(data.business_type).toBe('non_profit');
        expect(data.company.structure).toBe('unincorporated_non_profit');
        expect(data.company.tax_id).toBeUndefined();
    });

    test('Stripe asks the data of the person of a sole proprietorship', async () => {
        const company = createCompany({
            companyNumber: '0411.905.847',
            legalForm: CompanyLegalForm.SoleProprietorship,
        });
        await connect(await setup(company), company.id);

        const [data] = stripeMocker.createdAccounts;
        expect(data.business_type).toBe('individual');
        expect(data.company).toBeUndefined();
    });

    test.each([
        ['another legal form', { legalForm: CompanyLegalForm.Other }],
        ['the legal form of a government', { legalForm: CompanyLegalForm.PublicBody }],
        ['a legal form we did not ask yet', { legalForm: null }],
    ])('Stripe asks the type of a company with %s', async (_, data) => {
        const company = createCompany({ companyNumber: '0411.905.847', ...data });
        await connect(await setup(company), company.id);

        const [sent] = stripeMocker.createdAccounts;
        expect(sent.business_type).toBeUndefined();
        expect(sent.company.structure).toBeUndefined();
        expect(sent.company.name).toBe('Ruimtereis');
    });

    test.each([
        ['is refused while the first one is not completed', false],
        ['is created when the first one is completed', true],
    ])('A second account %s', async (_, isCompleted) => {
        const company = createCompany();
        const organization = await setup(company);
        const account = await stripeMocker.createStripeAccount(organization.id);
        account.meta.details_submitted = isCompleted;
        account.meta.charges_enabled = isCompleted;
        account.meta.payouts_enabled = isCompleted;
        await account.save();

        const request = connect(organization, company.id);
        if (isCompleted) {
            await request;
        } else {
            await expect(request).rejects.toThrow(
                STExpect.simpleError({ code: 'already_connected' }),
            );
        }
        expect(stripeMocker.createdAccounts).toHaveLength(isCompleted ? 1 : 0);
    });

    test('Only the refused data of a company is left out', async () => {
        const company = createCompany({
            companyNumber: '0411.905.847',
            legalForm: CompanyLegalForm.Association,
        });
        const organization = await setup(company);
        stripeMocker.refuseAccount = (data) => {
            if (data.company?.tax_id) {
                return { param: 'company[tax_id]', message: 'Invalid tax id' };
            }
            if (data.company?.address) {
                return { param: 'company[address][postal_code]', message: 'Invalid postal code' };
            }
        };

        await connect(organization, company.id);

        const data = stripeMocker.createdAccounts.at(-1)!;
        expect(data.business_type).toBe('non_profit');
        expect(data.company).toEqual({
            name: 'Ruimtereis',
            structure: 'incorporated_non_profit',
        });
        expect(await StripeAccount.where({ organizationId: organization.id })).toHaveLength(1);
    });

    test('An account is still created when Stripe refuses the company, in the same country', async () => {
        const company = createCompany(
            { companyNumber: '12345678', legalForm: CompanyLegalForm.Association },
            Country.Netherlands,
        );
        const organization = await setup(company);
        stripeMocker.refuseAccount = (data) =>
            data.company ? { message: 'These parameters can not be combined' } : undefined;

        await connect(organization, company.id);

        expect(stripeMocker.createdAccounts).toHaveLength(2);
        const [, data] = stripeMocker.createdAccounts;
        expect(data.country).toBe('NL');
        expect(data.company).toBeUndefined();
        expect(data.business_type).toBeUndefined();
        expect(data.business_profile.url).toBe(website);
        expect(await StripeAccount.where({ organizationId: organization.id })).toHaveLength(1);
    });

    test('A standard account is filled in too', async () => {
        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'standard');
        const company = createCompany(
            { companyNumber: '12345678', legalForm: CompanyLegalForm.Association },
            Country.Netherlands,
        );
        const organization = await setup(company);
        stripeMocker.refuseAccount = (data) =>
            data.company ? { message: 'These parameters can not be combined' } : undefined;

        await connect(organization, company.id);

        const [first, second] = stripeMocker.createdAccounts;
        expect(first).toMatchObject({
            type: 'standard',
            country: 'NL',
            business_type: 'non_profit',
            company: { name: 'Ruimtereis', structure: 'incorporated_non_profit' },
        });
        // Also without the refused data, because the country can't be changed later
        expect(second).toMatchObject({ type: 'standard', country: 'NL' });
        expect(second.company).toBeUndefined();
        expect(second.settings).toBeUndefined();
    });

    test('The country of the organization is used when Stripe refuses the country of the company', async () => {
        const company = createCompany({}, Country.Netherlands);
        stripeMocker.refuseAccount = (data) =>
            data.country === 'NL' ? { param: 'country', message: 'Not supported' } : undefined;

        await connect(await setup(company), company.id);

        expect(stripeMocker.createdAccounts.map((a) => a.country)).toEqual(['NL', 'BE']);
    });

    test('An account is still created when Stripe first refuses the business type and then the country', async () => {
        const company = createCompany({}, Country.Netherlands);
        const organization = await setup(company);
        stripeMocker.refuseAccount = (data) => {
            if (data.business_type) {
                return { param: 'business_type', message: 'Not supported' };
            }
            return data.country === 'NL' ? { message: 'Not supported' } : undefined;
        };

        await connect(organization, company.id);

        expect(stripeMocker.createdAccounts.map((a) => a.country)).toEqual(['NL', 'NL', 'BE']);
        expect(await StripeAccount.where({ organizationId: organization.id })).toHaveLength(1);
    });

    test('A company number with letters is not changed', async () => {
        const company = createCompany({ companyNumber: 'SC123456' }, Country.UnitedKingdom);
        await connect(await setup(company), company.id);

        const [data] = stripeMocker.createdAccounts;
        expect(data.company.tax_id).toBe('SC123456');
    });

    test('A refused website is also an error after Stripe refused the company', async () => {
        const company = createCompany();
        const organization = await setup(company);
        stripeMocker.refuseAccount = (data) =>
            data.company?.address
                ? { param: 'company[address][postal_code]', message: 'Invalid postal code' }
                : { param: 'business_profile[url]', message: 'Not a valid URL' };

        await expect(connect(organization, company.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'website' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(2);
    });

    test('A refused website is an error of the website, without a new account', async () => {
        const company = createCompany();
        const organization = await setup(company);
        stripeMocker.refuseAccount = () => ({
            param: 'business_profile[url]',
            message: 'Not a valid URL',
        });

        await expect(connect(organization, company.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'website' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(1);
        expect(await StripeAccount.where({ organizationId: organization.id })).toHaveLength(0);
    });

    test('A company of another organization cannot be used', async () => {
        const company = createCompany();
        await setup(company);
        const organization = await setup(createCompany());

        await expect(connect(organization, company.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'not_found' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(0);
    });

    test.each([
        {
            access: 'write access',
            level: PermissionLevel.Write,
            accessRights: [],
            isAllowed: false,
        },
        {
            access: 'access to the finances',
            level: PermissionLevel.None,
            accessRights: [AccessRight.OrganizationFinanceDirector],
            isAllowed: true,
        },
    ])(
        'An administrator with only $access can create an account: $isAllowed',
        async ({ level, accessRights, isAllowed }) => {
            const company = createCompany();
            const organization = await setup(company);
            const role = PermissionRoleDetailed.create({ name: 'Role', accessRights });
            organization.privateMeta.roles.push(role);
            await organization.save();

            const response = connect(
                organization,
                company.id,
                Permissions.create({ level, roles: [PermissionRole.create(role)] }),
            );
            if (isAllowed) {
                await response;
            } else {
                await expect(response).rejects.toThrow(
                    STExpect.simpleError({ code: 'permission_denied' }),
                );
            }
            expect(stripeMocker.createdAccounts).toHaveLength(isAllowed ? 1 : 0);
        },
    );
});
