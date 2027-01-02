import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Organization } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    Document,
    DocumentTemplate,
    DocumentTemplateFactory,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    DocumentStatus,
    DocumentTemplatePrivate,
    FiscalOrganiserField,
    Permissions,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PatchDocumentTemplatesEndpoint } from './PatchDocumentTemplatesEndpoint.js';

const endpoint = new PatchDocumentTemplatesEndpoint();
type Body = typeof endpoint extends Endpoint<any, any, infer B, any> ? B : never;

describe('Endpoint.PatchDocumentTemplatesEndpoint.delete', () => {
    let organization: Organization;
    let group: Group;
    let accessToken: string;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');

        organization = await new OrganizationFactory({}).create();
        group = await new GroupFactory({ organization }).create();
        const member = await new MemberFactory({ organization }).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        await new BalanceItemFactory({
            organizationId: organization.id,
            memberId: member.id,
            registrationId: registration.id,
            amount: 1,
            unitPrice: 100_0000,
            pricePaid: 100_0000,
        }).create();

        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        accessToken = (await SessionService.createSession(admin)).accessToken;
    });

    async function patchTemplates(arr: Body) {
        const request = Request.buildJson(
            'PATCH',
            '/organization/document-templates',
            organization.getApiHost(),
            arr,
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        const response = await testServer.test(endpoint, request);
        await QueueHandler.awaitAll();
        return response.body;
    }

    async function deleteTemplate(id: string) {
        const arr: Body = new PatchableArray();
        arr.addDelete(id);
        return await patchTemplates(arr);
    }

    async function restoreTemplate(id: string) {
        const arr: Body = new PatchableArray();
        arr.addPatch(DocumentTemplatePrivate.patch({ id, deletedAt: null }));
        return await patchTemplates(arr);
    }

    async function createTemplate(options: {
        status: DocumentStatus;
        updatesEnabled?: boolean;
        type?: string;
        year?: number;
        publishedAt?: Date;
    }) {
        const template = await new DocumentTemplateFactory({
            groups: [group],
            ...options,
        }).create();
        await template.buildAll();
        const documents = await Document.where({ templateId: template.id });
        expect(documents).toHaveLength(1);
        return { template, documents };
    }

    test('Deleting a draft template deletes it with its documents', async () => {
        const { template } = await createTemplate({ status: DocumentStatus.Draft });

        await deleteTemplate(template.id);

        expect(await DocumentTemplate.getByID(template.id)).toBeUndefined();
        expect(await Document.where({ templateId: template.id })).toEqual([]);
    });

    test('Deleting a published template with automatic changes keeps it and its documents', async () => {
        const { template, documents } = await createTemplate({
            status: DocumentStatus.Published,
            updatesEnabled: true,
        });

        await deleteTemplate(template.id);

        const deleted = await DocumentTemplate.getByID(template.id);
        expect(deleted?.deletedAt).toBeInstanceOf(Date);
        expect(deleted?.status).toBe(DocumentStatus.Published);
        expect(deleted?.updatesEnabled).toBe(true);

        const after = await Document.where({ templateId: template.id });
        expect(after.map((d) => [d.id, d.status, d.updatedAt.getTime()])).toEqual(
            documents.map((d) => [d.id, d.status, d.updatedAt.getTime()]),
        );
    });

    test('Deleting a published template without automatic changes keeps it and its documents', async () => {
        const { template, documents } = await createTemplate({
            status: DocumentStatus.Published,
            updatesEnabled: true,
        });
        template.updatesEnabled = false;
        await template.save();

        await deleteTemplate(template.id);

        const deleted = await DocumentTemplate.getByID(template.id);
        expect(deleted?.deletedAt).toBeInstanceOf(Date);
        expect(deleted?.status).toBe(DocumentStatus.Published);
        const after = await Document.where({ templateId: template.id });
        expect(after.map((d) => [d.id, d.status])).toEqual(documents.map((d) => [d.id, d.status]));
    });

    test('Restoring a deleted template publishes it with automatic changes', async () => {
        const { template } = await createTemplate({
            status: DocumentStatus.Published,
            updatesEnabled: true,
        });
        await deleteTemplate(template.id);

        // Restoring ends in the same state whatever the template had before
        await DocumentTemplate.update()
            .where('id', template.id)
            .set('updatesEnabled', false)
            .update();

        const [restored] = (await restoreTemplate(template.id)) as DocumentTemplatePrivate[];
        expect(restored.deletedAt).toBeNull();
        expect(restored.status).toBe(DocumentStatus.Published);
        expect(restored.updatesEnabled).toBe(true);

        const saved = await DocumentTemplate.getByID(template.id);
        expect(saved?.deletedAt).toBeNull();
        expect(saved?.status).toBe(DocumentStatus.Published);
        expect(saved?.updatesEnabled).toBe(true);
    });

    describe('Restoring after automatic changes would have stopped', () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        async function deleteThenRestoreAt(
            options: { type: string; year?: number; publishedAt: Date },
            restoreAt: Date,
        ) {
            const { template } = await createTemplate({
                status: DocumentStatus.Published,
                updatesEnabled: true,
                ...options,
            });
            await deleteTemplate(template.id);

            vi.useFakeTimers({ now: restoreAt, toFake: ['Date'], shouldAdvanceTime: true });
            const [restored] = (await restoreTemplate(template.id)) as DocumentTemplatePrivate[];
            vi.useRealTimers();

            expect(restored.status).toBe(DocumentStatus.Published);
            expect((await DocumentTemplate.getByID(template.id))?.updatesEnabled).toBe(
                restored.updatesEnabled,
            );
            return restored.updatesEnabled;
        }

        test('A fiscal template restored before 1 March of the next year changes automatically', async () => {
            const updatesEnabled = await deleteThenRestoreAt(
                { type: 'fiscal', year: 2025, publishedAt: new Date(2026, 0, 10) },
                new Date(2026, 1, 28, 12),
            );
            expect(updatesEnabled).toBe(true);
        });

        test('A fiscal template restored from 1 March of the next year no longer changes automatically', async () => {
            const updatesEnabled = await deleteThenRestoreAt(
                { type: 'fiscal', year: 2025, publishedAt: new Date(2026, 0, 10) },
                new Date(2026, 2, 2, 12),
            );
            expect(updatesEnabled).toBe(false);
        });

        test('Another template restored within 90 days after publishing changes automatically', async () => {
            const updatesEnabled = await deleteThenRestoreAt(
                { type: 'participation', publishedAt: new Date(2026, 0, 10) },
                new Date(2026, 3, 1, 12),
            );
            expect(updatesEnabled).toBe(true);
        });

        test('Another template restored more than 90 days after publishing no longer changes automatically', async () => {
            const updatesEnabled = await deleteThenRestoreAt(
                { type: 'participation', publishedAt: new Date(2026, 0, 10) },
                new Date(2026, 3, 15, 12),
            );
            expect(updatesEnabled).toBe(false);
        });
    });

    test('A deleted template can only be changed by restoring it', async () => {
        const { template } = await createTemplate({
            status: DocumentStatus.Published,
            updatesEnabled: true,
        });
        await deleteTemplate(template.id);

        const arr: Body = new PatchableArray();
        arr.addPatch(DocumentTemplatePrivate.patch({ id: template.id, updatesEnabled: false }));
        await expect(patchTemplates(arr)).rejects.toThrow(
            STExpect.errorWithCode('document_template_deleted'),
        );

        const after = await DocumentTemplate.getByID(template.id);
        expect(after?.deletedAt).toBeInstanceOf(Date);
        expect(after?.updatesEnabled).toBe(true);
    });

    /**
     * Only one fiscal certificate per year can be sent to the tax authorities, a deleted one does not count
     */
    test('A deleted fiscal template frees its year, so it cannot be restored once another one exists', async () => {
        const { template: deletedFiscal } = await createTemplate({
            status: DocumentStatus.Published,
            updatesEnabled: true,
            type: 'fiscal',
            year: 2024,
        });
        await deleteTemplate(deletedFiscal.id);

        const newFiscal = await new DocumentTemplateFactory({
            groups: [group],
            type: 'fiscal',
            year: 2024,
            status: DocumentStatus.Draft,
        }).createWithoutSave();
        // Fiscal templates up to income year 2025 need a company number
        newFiscal.settings.fieldAnswers.set(
            FiscalOrganiserField.CompanyNumber,
            RecordTextAnswer.create({
                settings: RecordSettings.create({
                    id: FiscalOrganiserField.CompanyNumber,
                    type: RecordType.Text,
                }),
                value: '0123456749',
            }),
        );
        const arr: Body = new PatchableArray();
        arr.addPut(newFiscal.getPrivateStructure());
        const [created] = (await patchTemplates(arr)) as DocumentTemplatePrivate[];
        expect(created.year).toBe(2024);

        await expect(restoreTemplate(deletedFiscal.id)).rejects.toThrow(
            expect.objectContaining({
                code: 'double_fiscal_document',
                message:
                    'This year already has another fiscal document, so this one can not be restored',
            }),
        );
        expect((await DocumentTemplate.getByID(deletedFiscal.id))?.deletedAt).toBeInstanceOf(Date);

        // Once the other one is gone, the year is free again
        await deleteTemplate(created.id);
        const [restored] = (await restoreTemplate(deletedFiscal.id)) as DocumentTemplatePrivate[];
        expect(restored.deletedAt).toBeNull();
    });
});
