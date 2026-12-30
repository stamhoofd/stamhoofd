import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { DocumentTemplate, Organization, Token } from '@stamhoofd/models';
import { BelcotaxConnection, BelcotaxSubmission, Document } from '@stamhoofd/models';
import { DocumentStatus, FiscalOrganiserField, Permissions } from '@stamhoofd/structures';
import type { BelcotaxSubmission as BelcotaxSubmissionStruct } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import {
    BelcotaxSubmissionStatus,
    BelcotaxSubmitRequest,
} from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import type { BelcotaxTemplateStatus } from '@stamhoofd/structures/belcotax/BelcotaxTemplateStatus.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import type { BelcotaxFodMocker } from '../../../../../tests/helpers/BelcotaxFodMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initAdmin } from '../../../../../tests/init/initAdmin.js';
import {
    belcotaxCompanyNumber,
    connectBelcotax,
    initBelcotaxApi,
    initBelcotaxOrganization,
    initBelcotaxPlatform,
} from '../../../../../tests/init/initBelcotax.js';
import {
    belcotaxOrganiserAnswers,
    createBelcotaxDocument,
    createBelcotaxTemplate,
    isBelcotaxUpToDate,
} from '../../../../../tests/init/initBelcotaxTemplate.js';
import { BelcotaxSubmissionService } from '../../../../services/belcotax/BelcotaxSubmissionService.js';
import {
    BelcotaxMockBulks,
    BelcotaxMockOutcome,
} from '../../../../services/belcotax/local/BelcotaxBulkApiMockBulks.js';
import { GetDocumentTemplateBelcotaxEndpoint } from './GetDocumentTemplateBelcotaxEndpoint.js';
import { GetDocumentTemplateBelcotaxSubmissionEndpoint } from './GetDocumentTemplateBelcotaxSubmissionEndpoint.js';
import { SubmitDocumentTemplateBelcotaxEndpoint } from './SubmitDocumentTemplateBelcotaxEndpoint.js';

const platformCompanyNumber = '0207451227';

const withoutCompanyNumber = {
    ...belcotaxOrganiserAnswers,
    [FiscalOrganiserField.CompanyNumber]: '',
};

describe('Endpoint.SubmitDocumentTemplateBelcotax', () => {
    let fod: BelcotaxFodMocker;
    let organization: Organization;
    let token: Token;
    let companyId: string;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        fod = initBelcotaxApi();
        const context = await initBelcotaxOrganization();
        ({ organization, token } = context);
        companyId = context.company.id;
        BelcotaxMockBulks.reset();
        BelcotaxMockBulks.inProgressPolls = 0;
    });

    async function send<T>(endpoint: Endpoint<any, any, any, any>, request: Request, as: Token) {
        request.headers.authorization = 'Bearer ' + as.accessToken;
        return (await testServer.test(endpoint, request)).body as T;
    }

    async function submit(
        template: DocumentTemplate,
        as = token,
        host = organization.getApiHost(),
        documentId: string | null = null,
    ) {
        return await send<BelcotaxSubmissionStruct>(
            new SubmitDocumentTemplateBelcotaxEndpoint(),
            Request.buildJson(
                'POST',
                `/organization/document-templates/${template.id}/belcotax/submit`,
                host,
                BelcotaxSubmitRequest.create({ documentId }),
            ),
            as,
        );
    }

    async function getSubmission(
        template: DocumentTemplate,
        submissionId: string,
        as = token,
        host = organization.getApiHost(),
    ) {
        return await send<BelcotaxSubmissionStruct>(
            new GetDocumentTemplateBelcotaxSubmissionEndpoint(),
            Request.buildJson(
                'GET',
                `/organization/document-templates/${template.id}/belcotax/submissions/${submissionId}`,
                host,
            ),
            as,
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
            token,
        );
    }

    async function poll(submissionId: string) {
        await BelcotaxSubmissionService.poll((await BelcotaxSubmission.getByID(submissionId))!);
    }

    async function connectOrganization() {
        await connectBelcotax(fod, { host: organization.getApiHost(), token }, companyId);
    }

    test('sends only the documents of this template', async () => {
        await connectOrganization();
        const template = await createBelcotaxTemplate(organization.id);
        const sent = await createBelcotaxDocument(template);
        // A second fiscal template of the same company, which normally only exists for a deleted one
        const other = await createBelcotaxTemplate(organization.id);
        const notSent = await createBelcotaxDocument(other);

        const submission = await submit(template);
        expect(submission.status).toBe(BelcotaxSubmissionStatus.InProgress);
        expect(submission.documentCount).toBe(1);
        const stored = (await BelcotaxSubmission.getByID(submission.id))!;
        expect(stored.documents.map((d) => d.documentId)).toEqual([sent.id]);
        expect(stored.organizationId).toBe(organization.id);
        expect(stored.userId).not.toBeNull();

        await poll(submission.id);
        expect(await getSubmission(template, submission.id)).toMatchObject({
            status: BelcotaxSubmissionStatus.Accepted,
        });
        expect(await isBelcotaxUpToDate(sent)).toBe(true);
        expect(await isBelcotaxUpToDate(notSent)).toBe(false);
        expect(await getStatus(template)).toMatchObject({ pendingCount: 0 });
        expect(await getStatus(other)).toMatchObject({ pendingCount: 1 });
    });

    test('sends only the chosen document of this template', async () => {
        await connectBelcotax(fod, { host: organization.getApiHost(), token }, companyId);
        const template = await createBelcotaxTemplate(organization.id);
        const chosen = await createBelcotaxDocument(template);
        await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        const other = await createBelcotaxTemplate(organization.id);
        const ofOther = await createBelcotaxDocument(other);

        await expect(submit(template, token, undefined, ofOther.id)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_nothing_to_send'),
        );

        const submission = await submit(template, token, undefined, chosen.id);
        expect(submission.documentCount).toBe(1);
        await poll(submission.id);
        expect(await isBelcotaxUpToDate(chosen)).toBe(true);
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1 });
    });

    test('a refusal stays visible until the certificate is accepted', async () => {
        await connectBelcotax(fod, { host: organization.getApiHost(), token }, companyId);
        const template = await createBelcotaxTemplate(organization.id);
        const refused = await createBelcotaxDocument(template, { 'member.firstName': 'Geweigerd' });
        await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        await poll((await submit(template)).id);

        expect(await getStatus(template)).toMatchObject({
            pendingCount: 2,
            refusedDocumentIds: [refused.id],
            // Lena is sent next time
            lastSubmissionRejected: true,
        });
        const accepted = await submit(template);
        expect(accepted.documentCount).toBe(1);
        await poll(accepted.id);
        expect(await getStatus(template)).toMatchObject({
            pendingCount: 1,
            refusedDocumentIds: [refused.id],
            lastSubmissionRejected: false,
        });

        // FOD fixed it on their side
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.Accepted;
        await poll((await submit(template, token, undefined, refused.id)).id);
        expect(await getStatus(template)).toMatchObject({
            pendingCount: 0,
            refusedDocumentIds: [],
        });
    });

    test('the platform connection only sends the documents of this organization', async () => {
        const platform = await initBelcotaxPlatform();
        await connectBelcotax(fod, platform, { companyNumber: platformCompanyNumber });

        const template = await createBelcotaxTemplate(organization.id, {
            organiser: withoutCompanyNumber,
        });
        const document = await createBelcotaxDocument(template);

        const otherContext = await initBelcotaxOrganization();
        const otherTemplate = await createBelcotaxTemplate(otherContext.organization.id, {
            organiser: withoutCompanyNumber,
        });
        const otherDocument = await createBelcotaxDocument(otherTemplate);

        const submission = await submit(template);
        const stored = (await BelcotaxSubmission.getByID(submission.id))!;
        expect(stored.connectionId).toBe(
            (await BelcotaxConnection.getFor(null, platformCompanyNumber))!.id,
        );
        expect(stored.organizationId).toBe(organization.id);
        expect(stored.documents.map((d) => d.documentId)).toEqual([document.id]);

        await poll(submission.id);
        expect(await isBelcotaxUpToDate(document)).toBe(true);
        expect(await isBelcotaxUpToDate(otherDocument)).toBe(false);

        // The other organization can't read this submission through its own template
        await expect(
            getSubmission(otherTemplate, submission.id, otherContext.token, otherContext.host),
        ).rejects.toThrow(STExpect.errorWithCode('not_found'));
    });

    test('a bulk of the whole platform is not shown to an organization', async () => {
        const platform = await initBelcotaxPlatform();
        await connectBelcotax(fod, platform, { companyNumber: platformCompanyNumber });
        const template = await createBelcotaxTemplate(organization.id, {
            organiser: withoutCompanyNumber,
        });
        await createBelcotaxDocument(template);

        const connection = (await BelcotaxConnection.getFor(null, platformCompanyNumber))!;
        const bulk = (await BelcotaxSubmissionService.submit(connection, null))!;

        await expect(getSubmission(template, bulk.id)).rejects.toThrow(
            STExpect.errorWithCode('not_found'),
        );
        expect(await getStatus(template)).toMatchObject({ submissionInProgress: true });
    });

    test('refuses while Belcotax is still checking a previous bulk', async () => {
        await connectOrganization();
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        BelcotaxMockBulks.inProgressPolls = 2;

        const first = await submit(template);
        await poll(first.id);
        expect(await getSubmission(template, first.id)).toMatchObject({
            status: BelcotaxSubmissionStatus.InProgress,
        });
        expect(await getStatus(template)).toMatchObject({ submissionInProgress: true });

        await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        await expect(submit(template)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_submission_in_progress'),
        );
        expect(BelcotaxMockBulks.files).toHaveLength(1);

        await poll(first.id);
        await poll(first.id);
        expect(await getStatus(template)).toMatchObject({
            pendingCount: 1,
            submissionInProgress: false,
        });
        expect((await submit(template)).documentCount).toBe(1);
    });

    test('refuses when nothing has to be sent', async () => {
        await connectOrganization();
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template, {
            'member.nationalRegisterNumber': '18.05.05-123.00',
        });
        expect(await getStatus(template)).toMatchObject({ pendingCount: 1, problemCount: 1 });

        await expect(submit(template)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_nothing_to_send'),
        );
        expect(BelcotaxMockBulks.files).toHaveLength(0);
    });

    test('reports missing answers of the template, which block all its documents', async () => {
        await connectOrganization();
        const template = await createBelcotaxTemplate(organization.id, {
            organiser: {
                ...belcotaxOrganiserAnswers,
                [FiscalOrganiserField.ContactFirstName]: '',
                [FiscalOrganiserField.ContactLastName]: '',
                [FiscalOrganiserField.Email]: '',
            },
        });
        await createBelcotaxDocument(template);
        expect(await getStatus(template)).toMatchObject({
            pendingCount: 1,
            problemCount: 0,
            templateIssues: [
                'Vul de voornaam van de contactpersoon voor Belcotax in.',
                'Vul de achternaam van de contactpersoon voor Belcotax in.',
                'Vul het e-mailadres van de contactpersoon voor Belcotax in.',
            ],
        });

        await expect(submit(template)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_nothing_to_send'),
        );
        expect(BelcotaxMockBulks.files).toHaveLength(0);

        // A draft is not sent, so nothing is blocked yet
        template.status = DocumentStatus.Draft;
        await template.save();
        expect(await getStatus(template)).toMatchObject({ templateIssues: [] });
    });

    test('refuses without a working connection', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        await expect(submit(template)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_connection_required'),
        );

        await connectOrganization();
        const connection = (await BelcotaxConnection.getFor(
            organization.id,
            belcotaxCompanyNumber,
        ))!;
        connection.validUntil = new Date(Date.now() - 1000);
        await connection.save();
        await expect(submit(template)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_connection_required'),
        );

        const platformTemplate = await createBelcotaxTemplate(organization.id, {
            organiser: withoutCompanyNumber,
        });
        await createBelcotaxDocument(platformTemplate);
        await expect(submit(platformTemplate)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_connection_required'),
        );
        expect(BelcotaxMockBulks.files).toHaveLength(0);
    });

    test('is not available without the feature flag', async () => {
        const context = await initBelcotaxOrganization({ featureFlag: false });
        const template = await createBelcotaxTemplate(context.organization.id);
        await createBelcotaxDocument(template);

        await expect(submit(template, context.token, context.host)).rejects.toThrow(
            STExpect.errorWithCode('not_available'),
        );
    });

    test('requires full access to the documents', async () => {
        await connectOrganization();
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        const { adminToken } = await initAdmin({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Read }),
        });

        await expect(submit(template, adminToken)).rejects.toThrow(
            STExpect.simpleError({ statusCode: 403 }),
        );
        expect(BelcotaxMockBulks.files).toHaveLength(0);
    });
});
