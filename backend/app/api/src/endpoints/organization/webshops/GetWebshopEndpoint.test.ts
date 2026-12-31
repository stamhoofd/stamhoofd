import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, Token, UserFactory, WebshopFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Permissions,
    SeatingMasterplan,
    SeatingMasterplanElement,
    SeatingPlan,
    TranslatedString,
    WebshopAuthType,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { SessionService } from '../../../services/SessionService.js';

import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { GetWebshopEndpoint } from './GetWebshopEndpoint.js';

describe('Endpoint.GetWebshop', () => {
    // Test endpoint
    const endpoint = new GetWebshopEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test('Get webshop as signed in user', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const r = Request.buildJson(
            'GET',
            '/v244/webshop/' + webshop.id,
            organization.getApiHost(),
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        expect(response.body.id).toEqual(webshop.id);
        expect((response.body as any).privateMeta).toBeUndefined();
    });

    test('Webshop defaults to null as its default language', async () => {
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const r = Request.buildJson('GET', '/webshop/' + webshop.id, organization.getApiHost());

        const response = await testServer.test(endpoint, r);
        expect(response.body.meta.defaultLanguage).toBe(null);
    });

    test('Pictures to trace a hall are only visible to admins', async () => {
        const organization = await new OrganizationFactory({}).create();
        const elements = [
            SeatingMasterplanElement.create({ label: TranslatedString.create('Podium') }),
            SeatingMasterplanElement.create({
                label: TranslatedString.create('Floor plan'),
                onlyInEditor: true,
            }),
        ];
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.create({
                seatingPlans: [
                    SeatingPlan.create({ masterplan: SeatingMasterplan.create({ elements }) }),
                ],
            }),
        }).create();
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        const getLabels = async (accessToken?: string) => {
            const r = Request.buildJson('GET', '/webshop/' + webshop.id, organization.getApiHost());
            if (accessToken) {
                r.headers.authorization = 'Bearer ' + accessToken;
            }
            const response = await testServer.test(endpoint, r);
            return response.body.meta.seatingPlans[0].masterplan!.elements.map((e) =>
                e.label.toString(),
            );
        };

        expect(await getLabels()).toEqual(['Podium']);
        expect(await getLabels(token.accessToken)).toEqual(['Podium', 'Floor plan']);
    });

    test('Allow access without organization scope', async () => {
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const r = Request.buildJson('GET', '/webshop/' + webshop.id);

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        expect(response.body.id).toEqual(webshop.id);
        expect((response.body as any).privateMeta).toBeUndefined();
    });

    test('Reject anonymous access for required-auth webshop', async () => {
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.create({
                authType: WebshopAuthType.Required,
            }),
        }).create();

        const r = Request.buildJson('GET', '/webshop/' + webshop.id, organization.getApiHost());

        await expect(testServer.test(endpoint, r)).rejects.toThrow(
            STExpect.errorWithCode('not_authenticated'),
        );
    });

    test('Allow signed in user access for required-auth webshop', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.create({
                authType: WebshopAuthType.Required,
            }),
        }).create();

        const r = Request.buildJson('GET', '/webshop/' + webshop.id, organization.getApiHost());
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body.id).toEqual(webshop.id);
    });

    test('Get webshop as admin', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Read,
            }),
        }).create();
        const token = await SessionService.createSession(user);

        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const r = Request.buildJson(
            'GET',
            '/v244/webshop/' + webshop.id,
            organization.getApiHost(),
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        expect(response.body.id).toEqual(webshop.id);
        expect((response.body as any).privateMeta).toBeDefined();
    });

    test('Get webshop as admin that does not have access to specific webshop', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.None,
            }),
        }).create();
        const token = await SessionService.createSession(user);

        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const r = Request.buildJson(
            'GET',
            '/v244/webshop/' + webshop.id,
            organization.getApiHost(),
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        expect(response.body.id).toEqual(webshop.id);
        expect((response.body as any).privateMeta).toBeUndefined();
    });

    test('Get webshop as admin of a different organization', async () => {
        const organization = await new OrganizationFactory({}).create();
        const organization2 = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization: organization2,
            permissions: Permissions.create({
                level: PermissionLevel.Read,
            }),
        }).create();

        const token = await SessionService.createSession(user);
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const r = Request.buildJson(
            'GET',
            '/v244/webshop/' + webshop.id,
            organization.getApiHost(),
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect((response.body as any).privateMeta).toBeUndefined();
    });
});
