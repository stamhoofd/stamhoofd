import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import { BelcotaxConnection, DocumentTemplate } from '@stamhoofd/models';
import {
    DocumentStatus,
    DocumentTemplatePrivate,
    FiscalOrganiserField,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import {
    belcotaxCompanyNumber,
    initBelcotaxOrganization,
    initBelcotaxPlatform,
} from '../../../../../tests/init/initBelcotax.js';
import {
    belcotaxOrganiserAnswers,
    createBelcotaxDocument,
    createBelcotaxTemplate,
} from '../../../../../tests/init/initBelcotaxTemplate.js';
import { PatchDocumentTemplatesEndpoint } from './PatchDocumentTemplatesEndpoint.js';

const withoutCompanyNumber = {
    ...belcotaxOrganiserAnswers,
    [FiscalOrganiserField.CompanyNumber]: '',
};

describe('Endpoint.PatchDocumentTemplatesEndpoint.belcotax', () => {
    let organization: Organization;
    let token: Token;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    async function init({ featureFlag = true } = {}) {
        ({ organization, token } = await initBelcotaxOrganization({ featureFlag }));
    }

    async function patch(
        template: DocumentTemplate,
        patch: AutoEncoderPatchType<DocumentTemplatePrivate>,
    ) {
        const body = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplatePrivate>;
        patch.id = template.id;
        body.addPatch(patch);
        return await send(body);
    }

    async function remove(template: DocumentTemplate) {
        const body = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplatePrivate>;
        body.addDelete(template.id);
        return await send(body);
    }

    async function send(body: PatchableArrayAutoEncoder<DocumentTemplatePrivate>) {
        const request = Request.buildJson(
            'PATCH',
            '/organization/document-templates',
            organization.getApiHost(),
            body,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(new PatchDocumentTemplatesEndpoint(), request);
    }

    async function connect(
        organizationId: string | null,
        companyNumber: string,
        { expired = false } = {},
    ) {
        const connection = new BelcotaxConnection();
        connection.organizationId = organizationId;
        connection.companyNumber = companyNumber;
        connection.representativeName = 'An Claes';
        connection.refreshToken = 'refresh-token';
        connection.validUntil = new Date(Date.now() + (expired ? -1 : 1) * 24 * 60 * 60 * 1000);
        await connection.save();
        return connection;
    }

    async function reload(template: DocumentTemplate) {
        return (await DocumentTemplate.getByID(template.id))!;
    }

    async function createDeleted() {
        const template = await createBelcotaxTemplate(organization.id);
        template.updatesEnabled = true;
        template.deletedAt = new Date();
        await template.save();
        return template;
    }

    const required = STExpect.errorWithCode('belcotax_connection_required');

    describe('publishing a draft', () => {
        test('is refused without a connection', async () => {
            await init();
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await expect(
                patch(
                    template,
                    DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
                ),
            ).rejects.toThrow(required);
            expect((await reload(template)).status).toBe(DocumentStatus.Draft);
        });

        test('is refused with an expired connection', async () => {
            await init();
            await connect(organization.id, belcotaxCompanyNumber, { expired: true });
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await expect(
                patch(
                    template,
                    DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
                ),
            ).rejects.toThrow(required);
        });

        test('is refused with only a connection of another organization', async () => {
            await init();
            const other = await initBelcotaxOrganization();
            await connect(other.organization.id, belcotaxCompanyNumber);
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await expect(
                patch(
                    template,
                    DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
                ),
            ).rejects.toThrow(required);
        });

        test('works with a connection', async () => {
            await init();
            await connect(organization.id, belcotaxCompanyNumber);
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await patch(
                template,
                DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
            );
            expect((await reload(template)).status).toBe(DocumentStatus.Published);
        });

        test('works without a connection when the feature is off', async () => {
            await init({ featureFlag: false });
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await patch(
                template,
                DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
            );
            expect((await reload(template)).status).toBe(DocumentStatus.Published);
        });

        test('needs a connection of the platform without company number', async () => {
            await init();
            await initBelcotaxPlatform();
            // A connection of the organization does not send templates without company number
            await connect(organization.id, belcotaxCompanyNumber);
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
                organiser: withoutCompanyNumber,
            });

            await expect(
                patch(
                    template,
                    DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
                ),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'belcotax_connection_required', message: /platform/ }),
            );

            await connect(null, '0207451227');
            await patch(
                template,
                DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
            );
            expect((await reload(template)).status).toBe(DocumentStatus.Published);
        });

        test('a draft can still be edited without a connection', async () => {
            await init();
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await patch(template, DocumentTemplatePrivate.patch({ updatesEnabled: true }));
            expect((await reload(template)).updatesEnabled).toBe(true);
        });
    });

    describe('restoring a deleted template', () => {
        test('is refused without a connection', async () => {
            await init();
            const template = await createDeleted();

            await expect(
                patch(template, DocumentTemplatePrivate.patch({ deletedAt: null })),
            ).rejects.toThrow(required);
            expect((await reload(template)).deletedAt).not.toBeNull();
        });

        test('works with a connection', async () => {
            await init();
            await connect(organization.id, belcotaxCompanyNumber);
            const template = await createDeleted();

            await patch(template, DocumentTemplatePrivate.patch({ deletedAt: null }));
            expect((await reload(template)).deletedAt).toBeNull();
        });

        test('works without a connection when the feature is off', async () => {
            await init({ featureFlag: false });
            const template = await createDeleted();

            await patch(template, DocumentTemplatePrivate.patch({ deletedAt: null }));
            expect((await reload(template)).deletedAt).toBeNull();
        });
    });

    describe('deleting a published template', () => {
        for (const updatesEnabled of [true, false]) {
            test(`is refused without a connection, with automatic changes ${updatesEnabled ? 'on' : 'off'}`, async () => {
                await init();
                const template = await createBelcotaxTemplate(organization.id);
                template.updatesEnabled = updatesEnabled;
                await template.save();
                const document = await createBelcotaxDocument(template);
                document.belcotaxHash = 'accepted';
                await document.save();

                await expect(remove(template)).rejects.toThrow(required);
                expect((await reload(template)).deletedAt).toBeNull();
            });

            test(`works with a connection, with automatic changes ${updatesEnabled ? 'on' : 'off'}`, async () => {
                await init();
                await connect(organization.id, belcotaxCompanyNumber);
                const template = await createBelcotaxTemplate(organization.id);
                template.updatesEnabled = updatesEnabled;
                await template.save();

                await remove(template);
                expect((await reload(template)).deletedAt).not.toBeNull();
            });
        }

        test('works without a connection when the feature is off', async () => {
            await init({ featureFlag: false });
            const template = await createBelcotaxTemplate(organization.id);

            await remove(template);
            expect((await reload(template)).deletedAt).not.toBeNull();
        });

        test('works without a connection when Belcotax has none of its certificates', async () => {
            await init();
            const template = await createBelcotaxTemplate(organization.id);
            await createBelcotaxDocument(template);

            await remove(template);
            expect((await reload(template)).deletedAt).not.toBeNull();
        });

        test('a draft can be deleted without a connection', async () => {
            await init();
            const template = await createBelcotaxTemplate(organization.id, {
                status: DocumentStatus.Draft,
            });

            await remove(template);
            expect(await DocumentTemplate.getByID(template.id)).toBeUndefined();
        });
    });

    describe('automatic changes', () => {
        test('switching them back on is refused without a connection', async () => {
            await init();
            const template = await createBelcotaxTemplate(organization.id);
            expect(template.updatesEnabled).toBe(false);

            await expect(
                patch(template, DocumentTemplatePrivate.patch({ updatesEnabled: true })),
            ).rejects.toThrow(required);
            expect((await reload(template)).updatesEnabled).toBe(false);
        });

        test('switching them back on works with a connection', async () => {
            await init();
            await connect(organization.id, belcotaxCompanyNumber);
            const template = await createBelcotaxTemplate(organization.id);

            await patch(template, DocumentTemplatePrivate.patch({ updatesEnabled: true }));
            expect((await reload(template)).updatesEnabled).toBe(true);
        });

        test('switching them back on works without a connection when the feature is off', async () => {
            await init({ featureFlag: false });
            const template = await createBelcotaxTemplate(organization.id);

            await patch(template, DocumentTemplatePrivate.patch({ updatesEnabled: true }));
            expect((await reload(template)).updatesEnabled).toBe(true);
        });

        test('switching them off works without a connection', async () => {
            await init();
            const template = await createBelcotaxTemplate(organization.id);
            template.updatesEnabled = true;
            await template.save();

            await patch(template, DocumentTemplatePrivate.patch({ updatesEnabled: false }));
            expect((await reload(template)).updatesEnabled).toBe(false);
        });
    });
});
