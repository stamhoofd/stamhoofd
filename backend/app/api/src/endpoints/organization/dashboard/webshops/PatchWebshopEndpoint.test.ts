import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, UserFactory, Webshop, WebshopFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Permissions,
    PrivateWebshop,
    Product,
    RecordCategory,
    RecordSettings,
    RecordType,
    RichText,
    TranslatedString,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { CustomerSettings } from '@stamhoofd/structures/webshops/CustomerSettings.js';
import { Language } from '@stamhoofd/types/Language';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { SessionService } from '../../../../services/SessionService.js';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { PatchWebshopEndpoint } from './PatchWebshopEndpoint.js';

describe('Endpoint.PatchWebshop', () => {
    const endpoint = new PatchWebshopEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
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
    type AdminContext = Awaited<ReturnType<typeof createAdminContext>>;

    describe('custom domains', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('domains', {
                ...STAMHOOFD.domains,
                webshopCname: 'shop.stamhoofd.test',
            });
        });

        async function createWebshopWithDomain(
            organizationId: string,
            options: { active: boolean; domain?: string; domainUri?: string },
        ) {
            const domain =
                options.domain ??
                'shop-' + Math.floor(Math.random() * 1_000_000_000) + '.example.test';
            const webshop = await new WebshopFactory({ organizationId }).create();
            webshop.domain = domain;
            webshop.domainUri = options.domainUri ?? '';
            webshop.meta.domainActive = options.active;
            await webshop.save();
            return { domain, webshop };
        }

        function buildDomainPatch(
            { organization, token }: AdminContext,
            webshop: Webshop,
            domain: string,
        ) {
            const patch = PrivateWebshop.patch({
                domain,
                domainUri: 'promo',
            });
            const request = Request.buildJson(
                'PATCH',
                '/webshop/' + webshop.id,
                organization.getApiHost(),
                patch,
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return request;
        }

        test.each([
            ['an active', true],
            ['an inactive', false],
        ])('cannot use %s domain of another organization', async (_, active) => {
            const owner = await createAdminContext();
            const { domain } = await createWebshopWithDomain(owner.organization.id, { active });

            const context = await createAdminContext();
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
            }).create();

            await expect(
                testServer.test(endpoint, buildDomainPatch(context, webshop, domain)),
            ).rejects.toThrow(STExpect.simpleError({ code: 'domain_already_used' }));

            const webshops = await Webshop.getByDomainOnly(domain);
            expect(webshops.map((w) => w.organizationId)).toEqual([owner.organization.id]);
        });

        async function createSharedDomain(options: { ownActive: boolean }) {
            const owner = await createAdminContext();
            const { domain } = await createWebshopWithDomain(owner.organization.id, {
                active: true,
            });

            const context = await createAdminContext();
            await createWebshopWithDomain(context.organization.id, {
                active: options.ownActive,
                domain,
                domainUri: 'own',
            });
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
            }).create();

            return { context, webshop, domain };
        }

        test('cannot use a domain of another organization when the own webshop on it is inactive', async () => {
            const { context, webshop, domain } = await createSharedDomain({ ownActive: false });

            await expect(
                testServer.test(endpoint, buildDomainPatch(context, webshop, domain)),
            ).rejects.toThrow(STExpect.simpleError({ code: 'domain_already_used' }));
        });

        test('can use a domain shared with another organization when the own webshop on it is active', async () => {
            const { context, webshop, domain } = await createSharedDomain({ ownActive: true });

            const response = await testServer.test(
                endpoint,
                buildDomainPatch(context, webshop, domain),
            );
            expect(response.body.domain).toBe(domain);
            expect(response.body.domainUri).toBe('promo');
        });

        test.each([
            ['an active', true],
            ['an inactive', false],
        ])('can use %s domain of the same organization', async (_, active) => {
            const context = await createAdminContext();
            const { domain } = await createWebshopWithDomain(context.organization.id, { active });
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
            }).create();

            const response = await testServer.test(
                endpoint,
                buildDomainPatch(context, webshop, domain),
            );
            expect(response.body.domain).toBe(domain);
            expect(response.body.domainUri).toBe('promo');
        });

        test('cannot use a domain of another organization when the domain has more than 200 own webshops', async () => {
            const owner = await createAdminContext();
            // Sorts the webshop of the other organization after the own ones in the (domain, domainUri) index
            const { domain } = await createWebshopWithDomain(owner.organization.id, {
                active: true,
                domainUri: 'zzz',
            });

            const context = await createAdminContext();
            await Promise.all(
                Array.from({ length: 200 }, (_, i) =>
                    createWebshopWithDomain(context.organization.id, {
                        active: false,
                        domain,
                        domainUri: 'own-' + i.toString().padStart(3, '0'),
                    }),
                ),
            );
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
            }).create();

            await expect(
                testServer.test(endpoint, buildDomainPatch(context, webshop, domain)),
            ).rejects.toThrow(STExpect.simpleError({ code: 'domain_already_used' }));
        });

        test('refreshes the DNS records when the domain is already active', async () => {
            const context = await createAdminContext();
            const { domain } = await createWebshopWithDomain(context.organization.id, {
                active: true,
            });
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
            }).create();
            const updateDNSRecords = vi
                .spyOn(Webshop.prototype, 'updateDNSRecords')
                .mockResolvedValue(undefined);

            try {
                await testServer.test(endpoint, buildDomainPatch(context, webshop, domain));
                expect(updateDNSRecords).toHaveBeenCalledOnce();
                expect(updateDNSRecords.mock.contexts[0]).toMatchObject({ id: webshop.id });
            } finally {
                updateDNSRecords.mockRestore();
            }
        });
    });

    test('defaultLanguage can be updated', async () => {
        const { organization, token } = await createAdminContext();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const patch = PrivateWebshop.patch({
            meta: WebshopMetaData.patch({
                defaultLanguage: Language.French,
            }),
        });
        const request = Request.buildJson(
            'PATCH',
            '/webshop/' + webshop.id,
            organization.getApiHost(),
            patch,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, request);
        expect(response.body.meta.defaultLanguage).toBe(Language.French);

        // Persisted in the database
        const reloaded = await Webshop.getByID(webshop.id);
        expect(reloaded?.meta.defaultLanguage).toBe(Language.French);
    });

    describe('meta', () => {
        test('meta.noServiceFee can be set by @stamhoofd.be user', async () => {
            const { organization, token } = await createAdminContext({
                isStamhoofd: true,
            });
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

            const patch = PrivateWebshop.patch({
                meta: WebshopMetaData.patch({
                    noServiceFees: true,
                }),
            });
            const request = Request.buildJson(
                'PATCH',
                '/webshop/' + webshop.id,
                organization.getApiHost(),
                patch,
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;

            const response = await testServer.test(endpoint, request);
            expect(response.body.meta.noServiceFees).toBe(true);

            // Persisted in the database
            const reloaded = await Webshop.getByID(webshop.id);
            expect(reloaded?.meta.noServiceFees).toBe(true);
        });

        test("meta.noServiceFee can't be set by non-@stamhoofd.be user", async () => {
            const { organization, token } = await createAdminContext();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

            const patch = PrivateWebshop.patch({
                meta: WebshopMetaData.patch({
                    noServiceFees: true,
                }),
            });
            const request = Request.buildJson(
                'PATCH',
                '/webshop/' + webshop.id,
                organization.getApiHost(),
                patch,
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );

            // Persisted in the database
            const reloaded = await Webshop.getByID(webshop.id);
            expect(reloaded?.meta.noServiceFees).not.toBe(true);
        });
    });

    describe('meta.customerSettings.recordCategory', () => {
        async function createWebshopWithCustomerQuestion() {
            const { organization, token } = await createAdminContext();
            const question = RecordSettings.create({
                name: TranslatedString.create('Opmerking'),
                type: RecordType.Text,
            });
            const category = RecordCategory.create({
                name: TranslatedString.create('Extra vragen'),
                records: [question],
            });
            const webshop = await new WebshopFactory({
                organizationId: organization.id,
                meta: WebshopMetaData.patch({
                    customerSettings: CustomerSettings.create({ recordCategory: category }),
                }),
            }).create();
            return { organization, token, webshop, category, question };
        }

        async function patchCustomerSettings(
            context: Pick<AdminContext, 'organization' | 'token'> & { webshop: Webshop },
            customerSettings: CustomerSettings | AutoEncoderPatchType<CustomerSettings>,
        ) {
            const patch = PrivateWebshop.patch({
                meta: WebshopMetaData.patch({ customerSettings }),
            });
            const request = Request.buildJson(
                'PATCH',
                '/webshop/' + context.webshop.id,
                context.organization.getApiHost(),
                patch,
            );
            request.headers.authorization = 'Bearer ' + context.token.accessToken;
            return testServer.test(endpoint, request);
        }

        function recordsPatch(
            question: RecordSettings,
            type: RecordType,
        ): PatchableArrayAutoEncoder<RecordSettings> {
            const records: PatchableArrayAutoEncoder<RecordSettings> = new PatchableArray();
            records.addPatch(RecordSettings.patch({ id: question.id, type }));
            return records;
        }

        test('rejects an incompatible type change of a saved question sent as a patch', async () => {
            const context = await createWebshopWithCustomerQuestion();

            await expect(
                patchCustomerSettings(
                    context,
                    CustomerSettings.patch({
                        recordCategory: RecordCategory.patch({
                            id: context.category.id,
                            records: recordsPatch(context.question, RecordType.Checkbox),
                        }),
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_record_type'));

            const reloaded = await Webshop.getByID(context.webshop.id);
            expect(reloaded?.meta.customerSettings.recordCategory?.records[0].type).toBe(
                RecordType.Text,
            );
        });

        test('rejects an incompatible type change of a saved question sent as a put', async () => {
            const context = await createWebshopWithCustomerQuestion();
            const changed = context.category.patch({
                records: recordsPatch(context.question, RecordType.Checkbox),
            });

            await expect(
                patchCustomerSettings(
                    context,
                    CustomerSettings.patch({
                        recordCategory: changed,
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_record_type'));

            const reloaded = await Webshop.getByID(context.webshop.id);
            expect(reloaded?.meta.customerSettings.recordCategory?.records[0].type).toBe(
                RecordType.Text,
            );
        });

        test('allows a compatible type change of a saved question', async () => {
            const context = await createWebshopWithCustomerQuestion();

            const response = await patchCustomerSettings(
                context,
                CustomerSettings.patch({
                    recordCategory: RecordCategory.patch({
                        id: context.category.id,
                        records: recordsPatch(context.question, RecordType.Textarea),
                    }),
                }),
            );
            expect(response.body.meta.customerSettings.recordCategory?.records[0].type).toBe(
                RecordType.Textarea,
            );

            const reloaded = await Webshop.getByID(context.webshop.id);
            expect(reloaded?.meta.customerSettings.recordCategory?.records[0].type).toBe(
                RecordType.Textarea,
            );
        });

        test('rejects an incompatible type change of a saved question of a product', async () => {
            const { organization, token } = await createAdminContext();
            const question = RecordSettings.create({
                name: TranslatedString.create('Allergieën'),
                type: RecordType.Text,
            });
            const category = RecordCategory.create({
                name: TranslatedString.create('Extra vragen'),
                records: [question],
            });
            const product = Product.create({
                name: TranslatedString.create('Deelname'),
                enableCustomer: true,
                customerSettings: CustomerSettings.create({ recordCategory: category }),
            });
            const webshop = await new WebshopFactory({
                organizationId: organization.id,
                products: [product],
            }).create();

            const products: PatchableArrayAutoEncoder<Product> = new PatchableArray();
            products.addPatch(
                Product.patch({
                    id: product.id,
                    customerSettings: CustomerSettings.patch({
                        recordCategory: RecordCategory.patch({
                            id: category.id,
                            records: recordsPatch(question, RecordType.Checkbox),
                        }),
                    }),
                }),
            );
            const request = Request.buildJson(
                'PATCH',
                '/webshop/' + webshop.id,
                organization.getApiHost(),
                PrivateWebshop.patch({ products }),
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('invalid_record_type'),
            );

            const reloaded = await Webshop.getByID(webshop.id);
            expect(reloaded?.products[0].customerSettings?.recordCategory?.records[0].type).toBe(
                RecordType.Text,
            );
        });

        test('allows creating the category when the webshop has none yet', async () => {
            const { organization, token } = await createAdminContext();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
            const question = RecordSettings.create({
                name: TranslatedString.create('Opmerking'),
                type: RecordType.Checkbox,
            });
            const category = RecordCategory.create({
                name: TranslatedString.create('Extra vragen'),
                records: [question],
            });

            const response = await patchCustomerSettings(
                { organization, token, webshop },
                CustomerSettings.patch({ recordCategory: category }),
            );
            expect(
                response.body.meta.customerSettings.recordCategory?.records.map((r) => r.id),
            ).toEqual([question.id]);

            const reloaded = await Webshop.getByID(webshop.id);
            expect(reloaded?.meta.customerSettings.recordCategory?.records[0].type).toBe(
                RecordType.Checkbox,
            );
        });
    });

    test('A patched description is stored sanitized', async () => {
        const unsafe = () =>
            RichText.create({
                html: '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>',
                text: 'Welkom klik',
            });
        const { organization, token } = await createAdminContext();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const patch = PrivateWebshop.patch({
            meta: WebshopMetaData.patch({
                description: TranslatedRichText.create({
                    [Language.Dutch]: unsafe(),
                    [Language.French]: unsafe(),
                }),
            }),
        });
        const request = Request.buildJson(
            'PATCH',
            '/webshop/' + webshop.id,
            organization.getApiHost(),
            patch,
        );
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

        const stored = await Webshop.getByID(webshop.id);
        expect(stored!.meta.description.getIfExists(Language.Dutch)?.html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );
        expect(stored!.meta.description.getIfExists(Language.French)?.html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );
    });

    test('A patch without a description leaves a stored description untouched', async () => {
        const legacyHtml = '<p>Oud</p><img src="x" onerror="alert(1)"><div>tekst</div>';
        const { organization, token } = await createAdminContext();
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.patch({
                description: TranslatedRichText.create(
                    RichText.create({ html: legacyHtml, text: 'Oud' }),
                ),
            }),
        }).create();

        const patch = PrivateWebshop.patch({
            meta: WebshopMetaData.patch({ title: 'Nieuwe titel' }),
        });
        const request = Request.buildJson(
            'PATCH',
            '/webshop/' + webshop.id,
            organization.getApiHost(),
            patch,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, request);
        expect(response.body.meta.title.toString()).toBe('Nieuwe titel');

        const stored = await Webshop.getByID(webshop.id);
        expect(stored!.meta.description.html).toBe(legacyHtml);
    });

    describe('product descriptions', () => {
        const unsafe = RichText.create({
            html: '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>',
            text: 'Welkom klik',
        });

        async function patchProducts(
            { organization, token }: AdminContext,
            webshop: Webshop,
            products: PatchableArrayAutoEncoder<Product>,
        ) {
            const request = Request.buildJson(
                'PATCH',
                '/webshop/' + webshop.id,
                organization.getApiHost(),
                PrivateWebshop.patch({ products }),
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(endpoint, request);
            return (await Webshop.getByID(webshop.id))!;
        }

        test('are stored sanitized for new and changed products', async () => {
            const context = await createAdminContext();
            const existing = Product.create({ name: TranslatedString.create('Spaghetti') });
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
                products: [existing],
            }).create();

            const products: PatchableArrayAutoEncoder<Product> = new PatchableArray();
            products.addPatch(
                Product.patch({ id: existing.id, description: TranslatedRichText.create(unsafe) }),
            );
            products.addPut(
                Product.create({
                    name: TranslatedString.create('Lasagne'),
                    description: TranslatedRichText.create(unsafe),
                }),
            );

            const stored = await patchProducts(context, webshop, products);
            expect(stored.products.map((p) => p.description.html)).toEqual([
                '<p>Welkom</p><p>klik</p>',
                '<p>Welkom</p><p>klik</p>',
            ]);
        });

        test('are stored sanitized in every language', async () => {
            const context = await createAdminContext();
            const existing = Product.create({ name: TranslatedString.create('Spaghetti') });
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
                products: [existing],
            }).create();
            const description = TranslatedRichText.create({ nl: unsafe, fr: unsafe });

            const products: PatchableArrayAutoEncoder<Product> = new PatchableArray();
            products.addPatch(Product.patch({ id: existing.id, description }));

            const stored = await patchProducts(context, webshop, products);
            const { translations } = stored.products[0].description;
            expect(translations).toMatchObject({
                nl: { html: '<p>Welkom</p><p>klik</p>' },
                fr: { html: '<p>Welkom</p><p>klik</p>' },
            });
        });

        test('keep the markup of the editor', async () => {
            const context = await createAdminContext();
            const existing = Product.create({ name: TranslatedString.create('Spaghetti') });
            const webshop = await new WebshopFactory({
                organizationId: context.organization.id,
                products: [existing],
            }).create();
            const html =
                '<h2>Menu</h2><ul><li><p><strong>Vegetarisch</strong> mogelijk</p></li></ul><p class="info-box">Info</p><p><a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be">Menukaart</a></p>';

            const products: PatchableArrayAutoEncoder<Product> = new PatchableArray();
            products.addPatch(
                Product.patch({
                    id: existing.id,
                    description: TranslatedRichText.create(RichText.create({ html, text: 'Menu' })),
                }),
            );

            const stored = await patchProducts(context, webshop, products);
            expect(stored.products[0].description.html).toBe(html);
        });
    });
});
