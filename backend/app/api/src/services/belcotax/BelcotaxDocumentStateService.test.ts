import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import { BelcotaxConnection, Document, DocumentTemplate } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import type { PatchAnswers } from '@stamhoofd/structures';
import {
    DocumentData,
    DocumentSettings,
    DocumentStatus,
    Document as DocumentStruct,
    DocumentTemplatePrivate,
    FiscalOrganiserField,
} from '@stamhoofd/structures';
import type { BelcotaxTemplateStatus } from '@stamhoofd/structures/belcotax/BelcotaxTemplateStatus.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../tests/helpers/TestServer.js';
import {
    belcotaxCompanyNumber,
    initBelcotaxOrganization,
} from '../../../tests/init/initBelcotax.js';
import {
    belcotaxAnswers,
    createBelcotaxDocument,
    createBelcotaxTemplate,
    getBelcotaxExpectedHash,
    isBelcotaxUpToDate,
} from '../../../tests/init/initBelcotaxTemplate.js';
import { GetDocumentTemplateBelcotaxEndpoint } from '../../endpoints/organization/dashboard/documents/GetDocumentTemplateBelcotaxEndpoint.js';
import { PatchDocumentEndpoint } from '../../endpoints/organization/dashboard/documents/PatchDocumentEndpoint.js';
import { PatchDocumentTemplatesEndpoint } from '../../endpoints/organization/dashboard/documents/PatchDocumentTemplatesEndpoint.js';

describe('BelcotaxDocumentStateService', () => {
    let organization: Organization;
    let token: Token;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        ({ organization, token } = await initBelcotaxOrganization());
    });

    async function send<T>(endpoint: Endpoint<any, any, any, any>, request: Request) {
        request.headers.authorization = 'Bearer ' + token.accessToken;
        const response = await testServer.test(endpoint, request);
        await QueueHandler.awaitAll();
        return response.body as T;
    }

    async function patchDocument(patch: AutoEncoderPatchType<DocumentStruct>) {
        const body = new PatchableArray() as PatchableArrayAutoEncoder<DocumentStruct>;
        body.addPatch(patch);
        return await send<DocumentStruct[]>(
            new PatchDocumentEndpoint(),
            Request.buildJson('PATCH', '/organization/documents', organization.getApiHost(), body),
        );
    }

    async function setDebtorFirstName(document: Document, firstName: string) {
        const fieldAnswers = new PatchMap() as PatchAnswers;
        for (const answer of belcotaxAnswers({ 'debtor.firstName': firstName }).values()) {
            fieldAnswers.set(answer.settings.id, answer);
        }
        return await patchDocument(
            DocumentStruct.patch({ id: document.id, data: DocumentData.patch({ fieldAnswers }) }),
        );
    }

    async function patchTemplate(
        template: DocumentTemplate,
        patch: AutoEncoderPatchType<DocumentTemplatePrivate>,
    ) {
        const body = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplatePrivate>;
        patch.id = template.id;
        body.addPatch(patch);
        await send(
            new PatchDocumentTemplatesEndpoint(),
            Request.buildJson(
                'PATCH',
                '/organization/document-templates',
                organization.getApiHost(),
                body,
            ),
        );
    }

    async function getStatus(template: DocumentTemplate) {
        return await send<BelcotaxTemplateStatus>(
            new GetDocumentTemplateBelcotaxEndpoint(),
            Request.buildJson(
                'GET',
                `/organization/document-templates/${template.id}/belcotax`,
                organization.getApiHost(),
            ),
        );
    }

    /**
     * What a submission does once Belcotax accepted the fiche
     */
    async function markAccepted(document: Document) {
        const expectedHash = await getBelcotaxExpectedHash(document);
        expect(expectedHash).not.toBeNull();
        await Document.update().set('belcotaxHash', expectedHash).where('id', document.id).update();
    }

    async function reload(document: Document) {
        return (await Document.getByID(document.id))!;
    }

    /**
     * Publishing and deleting a template that is sent to Belcotax need one
     */
    async function saveWorkingConnection() {
        const connection = new BelcotaxConnection();
        connection.organizationId = organization.id;
        connection.companyNumber = belcotaxCompanyNumber;
        connection.refreshToken = 'refresh-token';
        connection.validUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await connection.save();
    }

    test('an edit makes a sent document pending and undoing it makes it up to date again', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const other = await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        await markAccepted(document);
        await markAccepted(other);
        expect(await getStatus(template)).toMatchObject({ pendingCount: 0, problemCount: 0 });

        const [edited] = await setDebtorFirstName(document, 'Anna');
        expect(edited.belcotaxUpToDate).toBe(false);
        expect(await isBelcotaxUpToDate(document)).toBe(false);
        expect(await isBelcotaxUpToDate(other)).toBe(true);
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1, problemCount: 0 });

        const [undone] = await setDebtorFirstName(document, 'An');
        expect(undone.belcotaxUpToDate).toBe(true);
        expect(await getStatus(template)).toMatchObject({ pendingCount: 0, problemCount: 0 });
    });

    test('changing the organiser makes every document pending', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const documents = [
            await createBelcotaxDocument(template),
            await createBelcotaxDocument(template, { 'member.firstName': 'Lena' }),
        ];
        for (const document of documents) {
            await markAccepted(document);
        }

        const fieldAnswers = new PatchMap() as PatchAnswers;
        for (const answer of belcotaxAnswers({
            [FiscalOrganiserField.CompanyName]: 'Jeugdhuis De Zolder vzw',
        }).values()) {
            fieldAnswers.set(answer.settings.id, answer);
        }
        await patchTemplate(
            template,
            DocumentTemplatePrivate.patch({ settings: DocumentSettings.patch({ fieldAnswers }) }),
        );

        for (const document of documents) {
            expect(await isBelcotaxUpToDate(document)).toBe(false);
        }
        expect(await getStatus(template)).toMatchObject({ pendingCount: 2, problemCount: 0 });
    });

    test('deleting a sent document makes it pending, deleting one that was never sent does not', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const sent = await createBelcotaxDocument(template);
        const notSent = await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        await markAccepted(sent);
        await patchDocument(
            DocumentStruct.patch({ id: notSent.id, status: DocumentStatus.Deleted }),
        );
        expect(await getStatus(template)).toMatchObject({ pendingCount: 0 });

        await patchDocument(DocumentStruct.patch({ id: sent.id, status: DocumentStatus.Deleted }));

        const reloadedSent = await reload(sent);
        expect(reloadedSent.status).toBe(DocumentStatus.Deleted);
        expect(await getBelcotaxExpectedHash(sent)).toBeNull();
        expect(reloadedSent.belcotaxHash).not.toBeNull();
        expect(await isBelcotaxUpToDate(sent)).toBe(false);

        expect(await getBelcotaxExpectedHash(notSent)).toBeNull();
        expect(await isBelcotaxUpToDate(notSent)).toBeNull();
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1, problemCount: 0 });
    });

    test('an incomplete document is pending and counted as a problem', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        const incomplete = await createBelcotaxDocument(template, {
            'member.firstName': 'Lena',
            'member.nationalRegisterNumber': '18.05.05-123.00',
        });
        expect(incomplete.status).toBe(DocumentStatus.MissingData);
        expect(await getBelcotaxExpectedHash(incomplete)).not.toBeNull();

        expect(await getStatus(template)).toMatchObject({ pendingCount: 2, problemCount: 1 });
    });

    test('the cancellation of an incomplete document is not a problem', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const incomplete = await createBelcotaxDocument(template, {
            'member.nationalRegisterNumber': '18.05.05-123.00',
        });
        await markAccepted(incomplete);
        template.deletedAt = new Date();
        await template.save();

        expect((await reload(incomplete)).status).toBe(DocumentStatus.MissingData);
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1, problemCount: 0 });
    });

    test('the documents of a draft template are only expected once it is published', async () => {
        const template = await createBelcotaxTemplate(organization.id, {
            status: DocumentStatus.Draft,
        });
        const document = await createBelcotaxDocument(template);
        expect(await getBelcotaxExpectedHash(document)).toBeNull();
        expect(await getStatus(template)).toMatchObject({ pendingCount: 0 });

        await saveWorkingConnection();

        await patchTemplate(
            template,
            DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }),
        );

        expect(await getBelcotaxExpectedHash(document)).not.toBeNull();
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1 });
    });

    test('deleting a template cancels its sent documents and restoring it undoes that', async () => {
        await saveWorkingConnection();
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        await markAccepted(document);

        template.updatesEnabled = true;
        await template.save();
        const body = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplatePrivate>;
        body.addDelete(template.id);
        await send(
            new PatchDocumentTemplatesEndpoint(),
            Request.buildJson(
                'PATCH',
                '/organization/document-templates',
                organization.getApiHost(),
                body,
            ),
        );
        expect(await getBelcotaxExpectedHash(document)).toBeNull();
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1 });

        const deleted = (await DocumentTemplate.getByID(template.id))!;
        expect(deleted.deletedAt).not.toBeNull();
        deleted.deletedAt = null;
        await deleted.save({ forceSave: true });
        expect(await isBelcotaxUpToDate(document)).toBe(true);
    });

    test('documents of templates that are not sent to Belcotax get no hash', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        template.year = 2025;
        await template.save();
        const document = await createBelcotaxDocument(template);

        expect(await getBelcotaxExpectedHash(document)).toBeNull();
        await expect(getStatus(template)).rejects.toThrow(STExpect.errorWithCode('not_available'));
    });

    test('an administrator can not read the state of a template of another organization', async () => {
        const other = await initBelcotaxOrganization();
        const template = await createBelcotaxTemplate(other.organization.id);

        await expect(getStatus(template)).rejects.toThrow(STExpect.errorWithCode('not_found'));
    });

    test('without the feature flag the state is hidden', async () => {
        ({ organization, token } = await initBelcotaxOrganization({ featureFlag: false }));
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);

        const [patched] = await setDebtorFirstName(document, 'Anna');
        expect(patched.belcotaxUpToDate).toBeNull();
        expect(await isBelcotaxUpToDate(document)).toBe(false);
        await expect(getStatus(template)).rejects.toThrow(STExpect.errorWithCode('not_available'));
    });
});
