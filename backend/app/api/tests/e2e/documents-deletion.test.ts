import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { DocumentTemplate, Group, Organization, Registration, Token } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemFactory,
    Document,
    DocumentTemplateFactory,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
} from '@stamhoofd/models';
import { DocumentStatus, Document as DocumentStruct } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PatchDocumentEndpoint } from '../../src/endpoints/organization/dashboard/documents/PatchDocumentEndpoint.js';
import { RegistrationService } from '../../src/services/RegistrationService.js';
import { testServer } from '../helpers/TestServer.js';
import { initAdmin } from '../init/initAdmin.js';

describe('E2E.DocumentsDeletion', () => {
    let organization: Organization;
    let adminToken: Token;

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        organization = await new OrganizationFactory({}).create();
        ({ adminToken } = await initAdmin({ organization }));
    });

    async function init({
        status,
        updatesEnabled = true,
        minPricePaid = null,
    }: {
        status: DocumentStatus;
        updatesEnabled?: boolean;
        minPricePaid?: number | null;
    }): Promise<{
        group: Group;
        registration: Registration;
        template: DocumentTemplate;
        document: Document;
    }> {
        const group = await new GroupFactory({ organization }).create();
        const member = await new MemberFactory({ organization }).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        if (minPricePaid !== null) {
            await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                registrationId: registration.id,
                amount: 1,
                unitPrice: 40_0000,
                pricePaid: 40_0000,
            }).create();
        }
        const template = await new DocumentTemplateFactory({
            groups: [group],
            status,
            minPricePaid,
        }).create();
        await template.buildAll();

        const documents = await Document.where({ templateId: template.id });
        expect(documents.map((d) => d.registrationId)).toEqual([registration.id]);
        expect(documents[0].status).toBe(status);

        if (!updatesEnabled) {
            template.updatesEnabled = false;
            await template.save();
        }
        return { group, registration, template, document: documents[0] };
    }

    async function deleteManually(document: Document) {
        return await patchStatus(document, DocumentStatus.Deleted);
    }

    async function patchStatus(document: Document, status: DocumentStatus) {
        const patch = new PatchableArray() as PatchableArrayAutoEncoder<DocumentStruct>;
        patch.addPatch(DocumentStruct.patch({ id: document.id, status }));
        const request = Request.buildJson(
            'PATCH',
            '/organization/documents',
            organization.getApiHost(),
            patch,
        );
        request.headers.authorization = 'Bearer ' + adminToken.accessToken;
        return await testServer.test(new PatchDocumentEndpoint(), request);
    }

    test('A document of a published template is kept as deleted when its group is deleted', async () => {
        const { group, template, document } = await init({ status: DocumentStatus.Published });

        // Deletes the registrations of the group too, which unlinks the document
        await group.delete();
        await template.buildAll();

        const documents = await Document.where({ templateId: template.id });
        expect(documents.map((d) => d.id)).toEqual([document.id]);
        expect(documents[0].status).toBe(DocumentStatus.Deleted);
        expect(documents[0].registrationId).toBeNull();
    });

    test('A document of a draft template is removed when its group is deleted', async () => {
        const { group, template } = await init({ status: DocumentStatus.Draft });

        await group.delete();
        await template.buildAll();

        expect(await Document.where({ templateId: template.id })).toEqual([]);
    });

    test('Deregistering removes the document of a draft template', async () => {
        const { registration, document } = await init({ status: DocumentStatus.Draft });

        await RegistrationService.deactivate(registration);

        expect(await Document.getByID(document.id)).toBeUndefined();
    });

    test('Deregistering keeps the document of a published template as deleted', async () => {
        const { registration, document } = await init({ status: DocumentStatus.Published });

        await RegistrationService.deactivate(registration);

        const after = await Document.getByID(document.id);
        expect(after?.status).toBe(DocumentStatus.Deleted);
    });

    test('Deregistering does not change the document of a template without automatic changes', async () => {
        const { registration, document } = await init({
            status: DocumentStatus.Published,
            updatesEnabled: false,
        });

        await RegistrationService.deactivate(registration);

        const after = await Document.getByID(document.id);
        expect(after?.status).toBe(DocumentStatus.Published);
        expect(after?.registrationId).toBe(registration.id);
    });

    test('Deregistering does not change the document of a deleted template', async () => {
        const { registration, template, document } = await init({
            status: DocumentStatus.Published,
        });
        template.deletedAt = new Date();
        await template.save();

        await RegistrationService.deactivate(registration);

        const after = await Document.getByID(document.id);
        expect(after?.status).toBe(DocumentStatus.Published);
        expect(after?.registrationId).toBe(registration.id);
    });

    /**
     * The deleted document is left alone and the registration gets a new one next to it
     */
    async function expectNewDocument(registration: Registration, deleted: Document) {
        const documents = await Document.where({ registrationId: registration.id });
        expect(
            documents.filter((d) => d.status === DocumentStatus.Deleted).map((d) => d.id),
        ).toEqual([deleted.id]);

        const active = documents.filter((d) => d.status !== DocumentStatus.Deleted);
        expect(active.map((d) => d.status)).toEqual([DocumentStatus.Published]);
        expect(active[0].id).not.toBe(deleted.id);
    }

    test('Reactivating a registration creates a new document next to the deleted one', async () => {
        const { registration, document } = await init({ status: DocumentStatus.Published });

        await RegistrationService.deactivate(registration);
        await RegistrationService.markValid(registration.id);

        await expectNewDocument(registration, document);
    });

    test('A registration that matches again gets a new document next to the deleted one', async () => {
        const { registration, template, document } = await init({
            status: DocumentStatus.Published,
            minPricePaid: 10_0000,
        });
        const [balanceItem] = await BalanceItem.where({ registrationId: registration.id });

        balanceItem.pricePaid = 0;
        await balanceItem.save();
        await template.buildAll();
        expect((await Document.getByID(document.id))?.status).toBe(DocumentStatus.Deleted);

        balanceItem.pricePaid = 40_0000;
        await balanceItem.save();
        await template.buildAll();

        await expectNewDocument(registration, document);
    });

    test('A document an admin deletes is replaced by a new one on the next automatic update', async () => {
        const { registration, template, document } = await init({
            status: DocumentStatus.Published,
        });

        await deleteManually(document);
        await template.buildAll();

        await expectNewDocument(registration, document);
    });

    test('A deleted document can not be restored when the registration already got a new one', async () => {
        const { registration, template, document } = await init({
            status: DocumentStatus.Published,
        });

        await deleteManually(document);
        await template.buildAll();

        await expect(patchStatus(document, DocumentStatus.Published)).rejects.toThrow(
            STExpect.simpleError({ code: 'document_replaced' }),
        );
        await template.buildAll();

        await expectNewDocument(registration, document);
    });

    test('A deleted document can be restored when the registration did not get a new one', async () => {
        const { template, document } = await init({
            status: DocumentStatus.Published,
            updatesEnabled: false,
        });

        await deleteManually(document);
        const response = await patchStatus(document, DocumentStatus.Published);

        expect(response.body.map((d) => [d.id, d.status])).toEqual([
            [document.id, DocumentStatus.Published],
        ]);
        const documents = await Document.where({ templateId: template.id });
        expect(documents.map((d) => [d.id, d.status])).toEqual([
            [document.id, DocumentStatus.Published],
        ]);
    });

    test('A document an admin deletes stays deleted in a template without automatic changes', async () => {
        const { template, document } = await init({
            status: DocumentStatus.Published,
            updatesEnabled: false,
        });

        await deleteManually(document);
        await template.buildAll();

        const documents = await Document.where({ templateId: template.id });
        expect(documents.map((d) => [d.id, d.status])).toEqual([
            [document.id, DocumentStatus.Deleted],
        ]);
    });

    test('A document an admin deletes from a published template is kept as deleted', async () => {
        const { document } = await init({ status: DocumentStatus.Published });

        const response = await deleteManually(document);

        expect(response.body.map((d) => [d.id, d.status])).toEqual([
            [document.id, DocumentStatus.Deleted],
        ]);
        const after = await Document.getByID(document.id);
        expect(after?.status).toBe(DocumentStatus.Deleted);
    });

    test('A document an admin deletes from a template without automatic changes is kept as deleted', async () => {
        const { document } = await init({
            status: DocumentStatus.Published,
            updatesEnabled: false,
        });

        await deleteManually(document);

        const after = await Document.getByID(document.id);
        expect(after?.status).toBe(DocumentStatus.Deleted);
    });

    test('A document an admin deletes from a draft template is removed', async () => {
        const { document } = await init({ status: DocumentStatus.Draft });

        const response = await deleteManually(document);

        expect(response.body).toEqual([]);
        expect(await Document.getByID(document.id)).toBeUndefined();
    });
});
