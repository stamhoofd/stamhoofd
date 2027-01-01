import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, UserFactory, Webshop, WebshopFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Permissions,
    PrivateWebshop,
    Product,
    RichText,
    TranslatedString,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { Language } from '@stamhoofd/types/Language';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { SessionService } from '../../../../services/SessionService.js';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { CreateWebshopEndpoint } from './CreateWebshopEndpoint.js';

describe('Endpoint.CreateWebshop', () => {
    const endpoint = new CreateWebshopEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        TestUtils.setEnvironment('domains', {
            ...STAMHOOFD.domains,
            webshopCname: 'shop.stamhoofd.test',
        });
    });

    async function createAdminContext(options?: { isStamhoofd?: boolean }) {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            isStamhoofd: options?.isStamhoofd ?? false,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();
        const token = await SessionService.createSession(user);

        return { organization, token };
    }

    async function createWebshopWithDomain(organizationId: string, options: { active: boolean }) {
        const domain = 'shop-' + Math.floor(Math.random() * 1_000_000_000) + '.example.test';
        const webshop = await new WebshopFactory({ organizationId }).create();
        webshop.domain = domain;
        webshop.domainUri = '';
        webshop.meta.domainActive = options.active;
        await webshop.save();
        return { domain, webshop };
    }

    function buildCreateRequest(
        organization: { getApiHost(): string },
        token: { accessToken: string },
        domain: string,
        domainUri: string | null,
    ) {
        const body = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                name: TranslatedString.create('Promo'),
            }),
            domain,
            domainUri,
        });
        const request = Request.buildJson('POST', '/webshop', organization.getApiHost(), body);
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return request;
    }

    describe('custom domains', () => {
        test.each([
            ['with a domain uri', 'promo'],
            ['without a domain uri', null],
        ])('cannot use an active domain of another organization %s', async (_, domainUri) => {
            const owner = await createAdminContext();
            const { domain } = await createWebshopWithDomain(owner.organization.id, {
                active: true,
            });

            const { organization, token } = await createAdminContext();
            const request = buildCreateRequest(organization, token, domain, domainUri);

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'domain_already_used' }),
            );

            const webshops = await Webshop.getByDomainOnly(domain);
            expect(webshops.map((w) => w.organizationId)).toEqual([owner.organization.id]);
        });

        test('cannot use an active domain of another organization with different casing', async () => {
            const owner = await createAdminContext();
            const { domain } = await createWebshopWithDomain(owner.organization.id, {
                active: true,
            });

            const { organization, token } = await createAdminContext();
            const request = buildCreateRequest(organization, token, domain.toUpperCase(), 'promo');

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'domain_already_used' }),
            );
        });

        test.each([
            ['with a domain uri', 'promo'],
            ['without a domain uri', null],
        ])('cannot use an inactive domain of another organization %s', async (_, domainUri) => {
            const owner = await createAdminContext();
            const { domain } = await createWebshopWithDomain(owner.organization.id, {
                active: false,
            });

            const { organization, token } = await createAdminContext();
            const request = buildCreateRequest(organization, token, domain, domainUri);

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'domain_already_used' }),
            );

            const webshops = await Webshop.getByDomainOnly(domain);
            expect(webshops.map((w) => w.organizationId)).toEqual([owner.organization.id]);
        });

        async function createSharedDomain(options: { ownActive: boolean }) {
            const owner = await createAdminContext();
            const { domain } = await createWebshopWithDomain(owner.organization.id, {
                active: true,
            });

            const context = await createAdminContext();
            const ownWebshop = await new WebshopFactory({
                organizationId: context.organization.id,
            }).create();
            ownWebshop.domain = domain;
            ownWebshop.domainUri = 'own';
            ownWebshop.meta.domainActive = options.ownActive;
            await ownWebshop.save();

            return { ...context, domain };
        }

        test('cannot use a domain of another organization when the own webshop on it is inactive', async () => {
            const { organization, token, domain } = await createSharedDomain({ ownActive: false });
            const request = buildCreateRequest(organization, token, domain, 'promo');

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'domain_already_used' }),
            );
        });

        test('can use a domain shared with another organization when the own webshop on it is active', async () => {
            const { organization, token, domain } = await createSharedDomain({ ownActive: true });
            const request = buildCreateRequest(organization, token, domain, 'promo');

            const response = await testServer.test(endpoint, request);
            expect(response.body.domain).toBe(domain);
            expect(response.body.domainUri).toBe('promo');
        });

        test('cannot use a domain of another organization when the domain has more than 200 own webshops', async () => {
            const owner = await createAdminContext();
            const { domain, webshop: ownerWebshop } = await createWebshopWithDomain(
                owner.organization.id,
                { active: true },
            );
            // Sorts the webshop of the other organization after the own ones in the (domain, domainUri) index
            ownerWebshop.domainUri = 'zzz';
            await ownerWebshop.save();

            const { organization, token } = await createAdminContext();
            await Promise.all(
                Array.from({ length: 200 }, async (_, i) => {
                    const webshop = await new WebshopFactory({
                        organizationId: organization.id,
                    }).create();
                    webshop.domain = domain;
                    webshop.domainUri = 'own-' + i.toString().padStart(3, '0');
                    await webshop.save();
                }),
            );

            const request = buildCreateRequest(organization, token, domain, 'promo');
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'domain_already_used' }),
            );
        });

        test('can add a webshop on an inactive domain of the same organization', async () => {
            const { organization, token } = await createAdminContext();
            const { domain } = await createWebshopWithDomain(organization.id, { active: false });

            const request = buildCreateRequest(organization, token, domain, 'promo');
            const response = await testServer.test(endpoint, request);

            expect(response.body.domain).toBe(domain);
            expect(response.body.domainUri).toBe('promo');
        });

        test('can add a webshop on an active domain of the same organization', async () => {
            const { organization, token } = await createAdminContext();
            const { domain } = await createWebshopWithDomain(organization.id, { active: true });

            const request = buildCreateRequest(organization, token, domain, 'promo');
            const response = await testServer.test(endpoint, request);

            expect(response.body.domain).toBe(domain);
            expect(response.body.domainUri).toBe('promo');
        });
    });

    function buildRequest(
        organization: Awaited<ReturnType<typeof createAdminContext>>['organization'],
        accessToken: string,
    ) {
        const body = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                name: TranslatedString.create('Test webshop'),
                noServiceFees: true,
            }),
        });
        const request = Request.buildJson('POST', '/webshop', organization.getApiHost(), body);
        request.headers.authorization = 'Bearer ' + accessToken;
        return request;
    }

    describe('meta.noServiceFees', () => {
        test('is kept when created by a @stamhoofd.be user', async () => {
            const { organization, token } = await createAdminContext({ isStamhoofd: true });

            const response = await testServer.test(
                endpoint,
                buildRequest(organization, token.accessToken),
            );
            expect(response.body.meta.noServiceFees).toBe(true);

            const reloaded = await Webshop.getByID(response.body.id);
            expect(reloaded?.meta.noServiceFees).toBe(true);
        });

        test('is reset when created by a non-@stamhoofd.be user', async () => {
            const { organization, token } = await createAdminContext();

            const response = await testServer.test(
                endpoint,
                buildRequest(organization, token.accessToken),
            );
            expect(response.body.meta.noServiceFees).toBe(false);

            const reloaded = await Webshop.getByID(response.body.id);
            expect(reloaded?.meta.noServiceFees).toBe(false);
        });
    });

    test('The description is stored sanitized', async () => {
        const unsafe = () =>
            RichText.create({
                html: '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>',
                text: 'Welkom klik',
            });
        const { organization, token } = await createAdminContext();
        const body = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                name: TranslatedString.create('Promo'),
                description: TranslatedRichText.create({
                    [Language.Dutch]: unsafe(),
                    [Language.French]: unsafe(),
                }),
            }),
        });
        const request = Request.buildJson('POST', '/webshop', organization.getApiHost(), body);
        request.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, request);
        expect(response.body.meta.description.getIfExists(Language.Dutch)?.html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );
        expect(response.body.meta.description.getIfExists(Language.French)?.html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );
        expect(response.body.meta.description.getIfExists(Language.French)?.text).toBe(
            'Welkom klik',
        );

        const stored = await Webshop.getByID(response.body.id);
        expect(stored!.meta.description.getIfExists(Language.Dutch)?.html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );
        expect(stored!.meta.description.getIfExists(Language.French)?.html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );
    });

    test('The description of a product is stored sanitized', async () => {
        const { organization, token } = await createAdminContext();
        const body = PrivateWebshop.create({
            meta: WebshopMetaData.create({ name: TranslatedString.create('Promo') }),
            products: [
                Product.create({
                    name: TranslatedString.create('Spaghetti'),
                    description: TranslatedRichText.create(
                        RichText.create({
                            html: '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>',
                            text: 'Welkom klik',
                        }),
                    ),
                }),
            ],
        });
        const request = Request.buildJson('POST', '/webshop', organization.getApiHost(), body);
        request.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, request);
        expect(response.body.products[0].description.html).toBe('<p>Welkom</p><p>klik</p>');

        const stored = await Webshop.getByID(response.body.id);
        expect(stored!.products[0].description.html).toBe('<p>Welkom</p><p>klik</p>');
        expect(stored!.products[0].description.text).toBe('Welkom klik');
    });
});
