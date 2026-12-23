import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    DocumentTemplate,
    DocumentTemplateFactory,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    DocumentPrivateSettings,
    DocumentStatus,
    DocumentTemplateDefinition,
    DocumentTemplatePrivate,
    Permissions,
} from '@stamhoofd/structures';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PatchDocumentTemplatesEndpoint } from './PatchDocumentTemplatesEndpoint.js';

const endpoint = new PatchDocumentTemplatesEndpoint();
type Body = typeof endpoint extends Endpoint<any, any, infer B, any> ? B : never;

describe('Endpoint.PatchDocumentTemplatesEndpoint.fiscalLock', () => {
    let organization: Organization;
    let accessToken: string;

    beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        accessToken = (await SessionService.createSession(admin)).accessToken;
    });

    async function createTemplate(status: DocumentStatus, type = 'fiscal', year = 2025) {
        return await new DocumentTemplateFactory({
            groups: [],
            organizationId: organization.id,
            type,
            status,
            year,
        }).create();
    }

    async function patch(
        template: DocumentTemplate,
        put: AutoEncoderPatchType<DocumentTemplatePrivate>,
    ) {
        const arr: Body = new PatchableArray();
        put.id = template.id;
        arr.addPatch(put);
        const request = Request.buildJson(
            'PATCH',
            '/organization/document-templates',
            organization.getApiHost(),
            arr,
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        const response = await testServer.test(endpoint, request);
        await QueueHandler.awaitAll();
        return response;
    }

    function changeYear(template: DocumentTemplate, year = 2024) {
        return patch(template, DocumentTemplatePrivate.patch({ year }));
    }

    function changeType(template: DocumentTemplate, type: string) {
        return patch(
            template,
            DocumentTemplatePrivate.patch({
                privateSettings: DocumentPrivateSettings.patch({
                    templateDefinition: DocumentTemplateDefinition.patch({ type }),
                }),
            }),
        );
    }

    async function reload(template: DocumentTemplate) {
        return (await DocumentTemplate.getByID(template.id))!;
    }

    const locked = STExpect.errorWithCode('fiscal_template_locked');

    test('the year of published fiscal certificates cannot change', async () => {
        const template = await createTemplate(DocumentStatus.Published);

        await expect(changeYear(template)).rejects.toThrow(locked);
        expect((await reload(template)).year).toBe(2025);
    });

    test('published fiscal certificates cannot change their type', async () => {
        const template = await createTemplate(DocumentStatus.Published);

        await expect(changeType(template, 'participation')).rejects.toThrow(locked);
        expect((await reload(template)).privateSettings.templateDefinition.type).toBe('fiscal');
    });

    test('a published document cannot become fiscal certificates', async () => {
        const template = await createTemplate(DocumentStatus.Published, 'participation');

        await expect(changeType(template, 'fiscal')).rejects.toThrow(locked);
        expect((await reload(template)).privateSettings.templateDefinition.type).toBe(
            'participation',
        );
    });

    test('the year of another published document can still change', async () => {
        const template = await createTemplate(DocumentStatus.Published, 'participation');

        await changeYear(template);
        expect((await reload(template)).year).toBe(2024);
    });

    test('the year and type of a draft can change', async () => {
        // From 2026 a de facto association has no number, so a draft without one can be saved
        const template = await createTemplate(DocumentStatus.Draft, 'fiscal', 2026);

        await changeYear(template, 2027);
        await changeType(template, 'participation');
        const after = await reload(template);
        expect(after.year).toBe(2027);
        expect(after.privateSettings.templateDefinition.type).toBe('participation');
    });
});
