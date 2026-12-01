import type { DocumentTemplate, Organization } from '@stamhoofd/models';
import { BelcotaxConnection, BelcotaxSubmission, Document } from '@stamhoofd/models';
import { BelcotaxDocument, FiscalOrganiserField } from '@stamhoofd/structures';
import { BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';

import type { BelcotaxFodMocker } from '../../../tests/helpers/BelcotaxFodMocker.js';
import {
    belcotaxCompanyNumber,
    connectBelcotax,
    initBelcotaxApi,
    initBelcotaxOrganization,
    initBelcotaxPlatform,
} from '../../../tests/init/initBelcotax.js';
import {
    belcotaxAnswers,
    belcotaxOrganiserAnswers,
    createBelcotaxDocument,
    createBelcotaxTemplate,
} from '../../../tests/init/initBelcotaxTemplate.js';
import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';
import { BelcotaxMockBulks, BelcotaxMockOutcome } from './local/BelcotaxBulkApiMockBulks.js';

describe('BelcotaxSubmissionService', () => {
    let fod: BelcotaxFodMocker;
    let organization: Organization;
    let connection: BelcotaxConnection;

    beforeAll(() => {
        BelcotaxDocumentStateService.listen();
    });

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        fod = initBelcotaxApi();
        const context = await initBelcotaxOrganization();
        organization = context.organization;
        await connectBelcotax(fod, context, context.company.id);
        connection = (await BelcotaxConnection.getFor(organization.id, belcotaxCompanyNumber))!;
        BelcotaxMockBulks.inProgressPolls = 0;
    });

    function sentLines(index: number) {
        return BelcotaxMockBulks.files[index]
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as Record<string, unknown>);
    }

    function ficheKeys(index: number) {
        return sentLines(index)
            .filter((line) => String(line.$s).startsWith('urn:f:d:'))
            .map((line) => line.k);
    }

    function key(template: DocumentTemplate, document: Document) {
        return BelcotaxDocument.ficheKey(template.year, document.id);
    }

    async function reload(document: Document) {
        return (await Document.getByID(document.id))!;
    }

    async function submitAndAccept() {
        const submission = await BelcotaxSubmissionService.submit(connection, organization.id);
        expect(submission?.status).toBe(BelcotaxSubmissionStatus.InProgress);
        await BelcotaxSubmissionService.poll(submission!);
        expect(submission!.status).toBe(BelcotaxSubmissionStatus.Accepted);
        return submission!;
    }

    function countTokenRequests() {
        return fod.requests.filter((r) => r.path.endsWith('/access_token')).length;
    }

    test('an accepted bulk makes its documents up to date', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const documents = [
            await createBelcotaxDocument(template),
            await createBelcotaxDocument(template, { 'member.firstName': 'Lena' }),
        ];
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            pendingCount: 2,
            connectionProblem: false,
        });

        const tokenRequests = countTokenRequests();
        const submission = await BelcotaxSubmissionService.submit(connection, organization.id);
        expect(countTokenRequests()).toBe(tokenRequests + 1);
        expect(submission!.organizationId).toBe(organization.id);
        expect(submission!.bulkId).not.toBeNull();
        // The bulk lists the documents by id
        const sorted = [...documents].sort((a, b) => (a.id < b.id ? -1 : 1));
        expect(ficheKeys(0)).toEqual(sorted.map((d) => key(template, d)));
        expect(submission!.documents.map((d) => d.documentId)).toEqual(sorted.map((d) => d.id));

        // Nothing changes before Belcotax decided
        expect((await reload(documents[0])).belcotaxHash).toBeNull();

        await BelcotaxSubmissionService.poll(submission!);
        expect(countTokenRequests()).toBe(tokenRequests + 2);
        expect(submission!.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(submission!.finishedAt).not.toBeNull();
        for (const document of documents) {
            const reloaded = await reload(document);
            expect(reloaded.belcotaxHash).toBe(reloaded.belcotaxExpectedHash);
            expect(reloaded.isBelcotaxUpToDate).toBe(true);
        }
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            pendingCount: 0,
        });

        // Nothing left to send: no bulk and no token refresh
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
        expect(BelcotaxMockBulks.files).toHaveLength(1);
        expect(countTokenRequests()).toBe(tokenRequests + 2);
    });

    test('only changed documents are sent again', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const changed = await createBelcotaxDocument(template);
        const unchanged = await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        await submitAndAccept();

        for (const [id, answer] of belcotaxAnswers({ 'registration.price': 80_0000 })) {
            changed.data.fieldAnswers.set(id, answer);
        }
        await changed.save();

        const submission = await submitAndAccept();
        expect(ficheKeys(1)).toEqual([key(template, changed)]);
        expect(submission.documents).toEqual([
            expect.objectContaining({
                documentId: changed.id,
                hash: (await reload(changed)).belcotaxExpectedHash,
            }),
        ]);
        expect((await reload(changed)).isBelcotaxUpToDate).toBe(true);
        expect((await reload(unchanged)).isBelcotaxUpToDate).toBe(true);
    });

    test('a deleted document that was sent is cancelled', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        await submitAndAccept();

        await template.deleteDocument(document);

        const submission = await submitAndAccept();
        expect(sentLines(1)).toEqual([{ $s: 'urn:f:x:1', k: key(template, document) }]);
        expect(submission.documents).toEqual([
            expect.objectContaining({ documentId: document.id, hash: null }),
        ]);

        const reloaded = await reload(document);
        expect(reloaded.belcotaxHash).toBeNull();
        expect(reloaded.isBelcotaxUpToDate).toBeNull();
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
    });

    test('a rejected bulk changes no document and is reported without its content', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const submission = (await BelcotaxSubmissionService.submit(
                connection,
                organization.id,
            ))!;
            await BelcotaxSubmissionService.poll(submission);

            expect(submission.status).toBe(BelcotaxSubmissionStatus.Rejected);
            expect(submission.errorMessage).toBeTruthy();
            const reported = errors.mock.calls.map((args) => args.join(' ')).join('\n');
            expect(reported).toContain(submission.bulkId!);
            expect(reported).toContain('checkNumberOfDays86');
            expect(reported).not.toContain('85073003328');
            expect(reported).not.toContain('Claes');
        } finally {
            errors.mockRestore();
        }

        const reloaded = await reload(document);
        expect(reloaded.belcotaxHash).toBeNull();
        expect(reloaded.isBelcotaxUpToDate).toBe(false);
    });

    test('a bulk refused on submit is rejected without bulk id', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.FormatErrors;
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const submission = (await BelcotaxSubmissionService.submit(
                connection,
                organization.id,
            ))!;
            expect(submission.status).toBe(BelcotaxSubmissionStatus.Rejected);
            expect(submission.bulkId).toBeNull();
            expect(errors).toHaveBeenCalled();
        } finally {
            errors.mockRestore();
        }

        // Nothing is open, so it can be sent again
        BelcotaxMockBulks.outcome = null;
        await submitAndAccept();
    });

    test('a second bulk is refused while the first one is in progress', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const first = await createBelcotaxDocument(template);
        BelcotaxMockBulks.inProgressPolls = 2;

        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        await BelcotaxSubmissionService.poll(submission);
        expect(submission.status).toBe(BelcotaxSubmissionStatus.InProgress);
        expect(submission.lastPolledAt).not.toBeNull();

        const second = await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        await expect(BelcotaxSubmissionService.submit(connection, organization.id)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_submission_in_progress'),
        );
        expect(BelcotaxMockBulks.files).toHaveLength(1);

        await BelcotaxSubmissionService.poll(submission);
        await BelcotaxSubmissionService.poll(submission);
        expect(submission.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect((await reload(first)).isBelcotaxUpToDate).toBe(true);

        BelcotaxMockBulks.inProgressPolls = 0;
        const next = await submitAndAccept();
        expect(next.documents.map((d) => d.documentId)).toEqual([second.id]);
    });

    test('incomplete documents are not sent', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const complete = await createBelcotaxDocument(template);
        const incomplete = await createBelcotaxDocument(template, {
            'member.firstName': 'Lena',
            'member.nationalRegisterNumber': '18.05.05-123.00',
        });

        const submission = await submitAndAccept();
        expect(submission.documents.map((d) => d.documentId)).toEqual([complete.id]);
        expect(ficheKeys(0)).toEqual([key(template, complete)]);

        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
        expect((await reload(incomplete)).isBelcotaxUpToDate).toBe(false);
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            pendingCount: 1,
            problemCount: 1,
        });
    });

    test('the platform connection sends the templates without company number', async () => {
        const platform = await initBelcotaxPlatform();
        const platformCompanyNumber = '0207451227';
        await connectBelcotax(fod, platform, { companyNumber: platformCompanyNumber });
        const platformConnection = (await BelcotaxConnection.getFor(null, platformCompanyNumber))!;

        const template = await createBelcotaxTemplate(organization.id, {
            organiser: { ...belcotaxOrganiserAnswers, [FiscalOrganiserField.CompanyNumber]: '' },
        });
        const document = await createBelcotaxDocument(template);
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            pendingCount: 1,
            connectionProblem: false,
        });

        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();

        const submission = (await BelcotaxSubmissionService.submit(platformConnection, null))!;
        expect(submission.connectionId).toBe(platformConnection.id);
        expect(submission.organizationId).toBeNull();
        expect(submission.documents.map((d) => d.documentId)).toEqual([document.id]);
        expect(ficheKeys(0)).toEqual([key(template, document)]);

        await BelcotaxSubmissionService.poll(submission);
        expect((await reload(document)).isBelcotaxUpToDate).toBe(true);
        expect(await BelcotaxSubmission.getInProgress(platformConnection.id)).toBeFalsy();
    });

    test('a template without connection reports a connection problem', async () => {
        const template = await createBelcotaxTemplate(organization.id, {
            organiser: {
                ...belcotaxOrganiserAnswers,
                [FiscalOrganiserField.CompanyNumber]: '0207451227',
            },
        });
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            connectionProblem: true,
        });
    });
});
