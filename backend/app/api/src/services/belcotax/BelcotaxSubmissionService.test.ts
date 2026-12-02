import { EmailMocker } from '@stamhoofd/email';
import type { DocumentTemplate, Organization } from '@stamhoofd/models';
import { BelcotaxConnection, BelcotaxSubmission, Document } from '@stamhoofd/models';
import { BelcotaxDocument, DocumentStatus, FiscalOrganiserField } from '@stamhoofd/structures';
import {
    BelcotaxSubmissionStatus,
    BelcotaxSubmittedDocument,
} from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';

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
    getBelcotaxExpectedHash,
    isBelcotaxUpToDate,
} from '../../../tests/init/initBelcotaxTemplate.js';
import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';
import { BelcotaxConnectionService } from './connection/BelcotaxConnectionService.js';
import {
    belcotaxMockFirstNames,
    BelcotaxMockBulks,
    BelcotaxMockOutcome,
} from './local/BelcotaxBulkApiMockBulks.js';

describe('BelcotaxSubmissionService', () => {
    let fod: BelcotaxFodMocker;
    let organization: Organization;
    let connection: BelcotaxConnection;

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

    async function developerMails(submission: BelcotaxSubmission) {
        return (await EmailMocker.transactional.getSucceededEmails()).filter(
            (e) => e.subject.startsWith('Belcotax: ') && e.html?.includes(submission.id),
        );
    }

    /**
     * The test documents are about An and Noah Claes
     */
    function expectNoFicheData(html: string | undefined) {
        for (const data of ['Claes', 'Noah', '85.07.30-033.28', '85073003328', '18050512372']) {
            expect(html).not.toContain(data);
        }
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

        // Belcotax may have it from the moment it is sent
        expect((await reload(documents[0])).belcotaxHash).toBe(Document.belcotaxUnknownHash);

        await BelcotaxSubmissionService.poll(submission!);
        expect(countTokenRequests()).toBe(tokenRequests + 2);
        expect(submission!.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(submission!.finishedAt).not.toBeNull();
        for (const document of documents) {
            expect((await reload(document)).belcotaxHash).toBe(
                await getBelcotaxExpectedHash(document),
            );
            expect(await isBelcotaxUpToDate(document)).toBe(true);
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
                hash: await getBelcotaxExpectedHash(changed),
            }),
        ]);
        expect(await isBelcotaxUpToDate(changed)).toBe(true);
        expect(await isBelcotaxUpToDate(unchanged)).toBe(true);
    });

    test('after a change of the conversion a certificate is sent once more', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const other = await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });

        // Nothing has to run after a document is saved to know what Belcotax should have
        const bulk = (await BelcotaxSubmissionService.buildBulk(connection, organization.id))!;
        for (const { documentId, hash } of bulk.documents) {
            await Document.update().set('belcotaxHash', hash).where('id', documentId).update();
        }
        expect(await isBelcotaxUpToDate(document)).toBe(true);
        expect(await BelcotaxSubmissionService.buildBulk(connection, organization.id)).toBeNull();

        // What Belcotax accepted before the conversion changed
        await Document.update()
            .set('belcotaxHash', 'hash-of-an-earlier-conversion')
            .where('id', document.id)
            .update();
        expect(await isBelcotaxUpToDate(document)).toBe(false);

        const submission = await submitAndAccept();
        expect(submission.documents.map((d) => d.documentId)).toEqual([document.id]);
        expect(await isBelcotaxUpToDate(document)).toBe(true);
        expect(await isBelcotaxUpToDate(other)).toBe(true);
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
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
        expect(await isBelcotaxUpToDate(document)).toBeNull();
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
    });

    test('a rejected bulk changes no document and is reported without its content', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;

        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        await BelcotaxSubmissionService.poll(submission);

        expect(submission.status).toBe(BelcotaxSubmissionStatus.Rejected);
        expect(submission.errorMessage).toBeTruthy();
        const mails = await developerMails(submission);
        expect(mails).toHaveLength(1);
        expect(mails[0].subject).toBe('Belcotax: zending geweigerd');
        expect(mails[0].html).toContain(Formatter.escapeHtml(organization.name));
        expect(mails[0].html).toContain(organization.id);
        expect(mails[0].html).toContain(connection.id);
        expect(mails[0].html).toContain(submission.bulkId!);
        expect(mails[0].html).toContain('checkNumberOfDays86');
        expectNoFicheData(mails[0].html);

        const reloaded = await reload(document);
        expect(reloaded.belcotaxHash).toBeNull();
        expect(await isBelcotaxUpToDate(document)).toBe(false);
    });

    test('a rejected bulk puts back the fiche Belcotax had', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        await submitAndAccept();
        const accepted = (await reload(document)).belcotaxHash;
        for (const [id, answer] of belcotaxAnswers({ 'registration.price': 80_0000 })) {
            document.data.fieldAnswers.set(id, answer);
        }
        await document.save();

        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const rejected = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        expect((await reload(document)).belcotaxHash).toBe(Document.belcotaxUnknownHash);
        await BelcotaxSubmissionService.poll(rejected);

        expect(rejected.status).toBe(BelcotaxSubmissionStatus.Rejected);
        expect((await reload(document)).belcotaxHash).toBe(accepted);
        expect(await isBelcotaxUpToDate(document)).toBe(false);
    });

    test('a bulk refused on submit is rejected without bulk id', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.FormatErrors;

        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        expect(submission.status).toBe(BelcotaxSubmissionStatus.Rejected);
        expect(submission.bulkId).toBeNull();
        expect((await reload(document)).belcotaxHash).toBeNull();
        const mails = await developerMails(submission);
        expect(mails).toHaveLength(1);
        expect(mails[0].html).toContain('Geweigerd bij het doorsturen');
        expectNoFicheData(mails[0].html);

        // Nothing is open, so it can be sent again when an administrator chooses it
        BelcotaxMockBulks.outcome = null;
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
        const retry = (await BelcotaxSubmissionService.submit(connection, organization.id, {
            documentIds: [document.id],
        }))!;
        await BelcotaxSubmissionService.poll(retry);
        expect(retry.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect((await reload(document)).belcotaxRefusedHash).toBeNull();
    });

    for (const firstName of Object.values(belcotaxMockFirstNames)) {
        test(`a refused certificate no longer holds up the others (${firstName})`, async () => {
            const template = await createBelcotaxTemplate(organization.id);
            const good = await createBelcotaxDocument(template);
            const refused = await createBelcotaxDocument(template, {
                'member.firstName': firstName,
            });

            const rejected = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
            await BelcotaxSubmissionService.poll(rejected);
            expect(rejected.status).toBe(BelcotaxSubmissionStatus.Rejected);
            expect(rejected.documents).toHaveLength(2);

            const next = await submitAndAccept();
            expect(next.documents.map((d) => d.documentId)).toEqual([good.id]);
            expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
            expect(await isBelcotaxUpToDate(refused)).toBe(false);

            // Corrected, it goes out by itself
            const corrected = await reload(refused);
            for (const [id, answer] of belcotaxAnswers({ 'member.firstName': 'Lena' })) {
                corrected.data.fieldAnswers.set(id, answer);
            }
            await corrected.save();
            await submitAndAccept();
            expect(await isBelcotaxUpToDate(refused)).toBe(true);
        });
    }

    test('a refused organiser holds back every certificate of its template only', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        const other = await createBelcotaxDocument(await createBelcotaxTemplate(organization.id));
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const rejected = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        BelcotaxMockBulks.bulks.get(rejected.bulkId!)!.issues = [
            { title: 'checkOrganiser', key: `STA-org-${template.id}`, line: 2 },
        ];
        await BelcotaxSubmissionService.poll(rejected);

        BelcotaxMockBulks.outcome = null;
        const next = await submitAndAccept();
        expect(next.documents.map((d) => d.documentId)).toEqual([other.id]);
    });

    test('a refusal without a certificate is tried again', async () => {
        await createBelcotaxDocument(await createBelcotaxTemplate(organization.id));
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const rejected = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        BelcotaxMockBulks.bulks.get(rejected.bulkId!)!.issues = [{ title: 'unknown' }];
        await BelcotaxSubmissionService.poll(rejected);
        expect(await BelcotaxSubmissionService.hasRefusedDocuments(rejected)).toBe(false);

        BelcotaxMockBulks.outcome = null;
        await submitAndAccept();
    });

    describe('the feedback of a rejection could not be fetched', () => {
        async function pollWithFailedFeedback(
            feedback: { status: number; body: unknown } = {
                status: 503,
                body: { title: 'Service unavailable' },
            },
        ) {
            const template = await createBelcotaxTemplate(organization.id);
            await createBelcotaxDocument(template, {
                'member.firstName': belcotaxMockFirstNames[BelcotaxMockOutcome.BusinessErrors],
            });
            const submission = (await BelcotaxSubmissionService.submit(
                connection,
                organization.id,
            ))!;
            return {
                submission,
                poll: async () => {
                    fod.forcedApiResponses.push(
                        { status: 200, body: { status: 'rejected' } },
                        feedback,
                    );
                    await BelcotaxSubmissionService.poll(submission);
                },
            };
        }

        test.each([
            { status: 503, body: { title: 'Service unavailable' } },
            { status: 200, body: 'half of the JS' },
        ])('the next poll fetches it again (HTTP $status)', async (feedback) => {
            const { submission, poll } = await pollWithFailedFeedback(feedback);
            await poll();
            expect(submission.status).toBe(BelcotaxSubmissionStatus.InProgress);
            expect(await developerMails(submission)).toHaveLength(0);

            await BelcotaxSubmissionService.poll(submission);
            expect(submission.status).toBe(BelcotaxSubmissionStatus.Rejected);
            expect(await BelcotaxSubmissionService.hasRefusedDocuments(submission)).toBe(true);
        });

        test('after 24 hours the bulk is rejected without it', async () => {
            const { submission, poll } = await pollWithFailedFeedback();
            submission.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
            await submission.save();
            await poll();

            expect(submission.status).toBe(BelcotaxSubmissionStatus.Rejected);
            // Belcotax has nothing of this bulk
            const [{ documentId }] = submission.documents;
            expect((await Document.getByID(documentId))!.belcotaxHash).toBeNull();
        });
    });

    test('an unexpected HTTP status fails the submission and is mailed to the developers', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        fod.forcedApiResponses.push({
            status: 500,
            body: { title: 'Internal error', detail: 'Noah Claes 18050512372' },
        });

        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        expect(submission.status).toBe(BelcotaxSubmissionStatus.Failed);
        expect(submission.errorMessage).toContain('HTTP 500');

        const mails = await developerMails(submission);
        expect(mails).toHaveLength(1);
        expect(mails[0].subject).toBe('Belcotax: onverwachte HTTP-status 500 op een zending');
        expect(mails[0].html).toContain(Formatter.escapeHtml(organization.name));
        expect(mails[0].html).toContain(organization.id);
        expect(mails[0].html).toContain(connection.id);
        expectNoFicheData(mails[0].html);
        expect((await reload(document)).belcotaxHash).toBe(Document.belcotaxUnknownHash);
        expect(await isBelcotaxUpToDate(document)).toBe(false);
    });

    test('a bulk that could not be sent leaves its documents unknown until a later bulk is accepted', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        await submitAndAccept();
        const acceptedHash = (await reload(document)).belcotaxHash;

        await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
        fod.forcedApiResponses.push({ networkError: true });
        const failed = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        expect(failed.status).toBe(BelcotaxSubmissionStatus.Failed);
        expect(failed.bulkId).toBeNull();
        expect(BelcotaxMockBulks.files).toHaveLength(1);

        // Only the documents of the failed bulk: Belcotax may have them
        const [lena] = failed.documents;
        expect(failed.documents).toHaveLength(1);
        expect((await Document.getByID(lena.documentId))!.belcotaxHash).toBe(
            Document.belcotaxUnknownHash,
        );
        expect((await reload(document)).belcotaxHash).toBe(acceptedHash);

        const next = await submitAndAccept();
        expect(next.documents.map((d) => d.documentId)).toEqual([lena.documentId]);
        expect((await Document.getByID(lena.documentId))!.belcotaxHash).toBe(lena.hash);
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
    });

    test('a document deleted after a failed bulk is cancelled', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        fod.forcedApiResponses.push({ networkError: true });
        const failed = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        expect(failed.status).toBe(BelcotaxSubmissionStatus.Failed);

        await template.deleteDocument(document);

        const submission = await submitAndAccept();
        expect(sentLines(0)).toEqual([{ $s: 'urn:f:x:1', k: key(template, document) }]);
        expect(submission.documents).toEqual([
            expect.objectContaining({ documentId: document.id, hash: null }),
        ]);
        expect((await reload(document)).belcotaxHash).toBeNull();
        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
    });

    test('a rejected bulk keeps the documents of a failed bulk unknown', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        fod.forcedApiResponses.push({ networkError: true });
        await BelcotaxSubmissionService.submit(connection, organization.id);

        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const rejected = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        await BelcotaxSubmissionService.poll(rejected);
        expect(rejected.status).toBe(BelcotaxSubmissionStatus.Rejected);
        expect((await reload(document)).belcotaxHash).toBe(Document.belcotaxUnknownHash);
    });

    test('a connection that expires while the feedback of a rejection is fetched fails the bulk', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;

        const run = BelcotaxConnectionService.run.bind(BelcotaxConnectionService);
        vi.spyOn(BelcotaxConnectionService, 'run').mockImplementationOnce(
            async (c, handler, options) =>
                await run(
                    c,
                    async (api) =>
                        await handler({
                            request: async (request) => {
                                if (request.path.endsWith('/feedback')) {
                                    throw BelcotaxConnectionService.expiredError();
                                }
                                return await api.request(request);
                            },
                        }),
                    options,
                ),
        );
        await BelcotaxSubmissionService.poll(submission);

        expect(submission.status).toBe(BelcotaxSubmissionStatus.Failed);
    });

    test('a bulk that stopped before it was sent is closed, also when nothing is left to send', async () => {
        const abandoned = new BelcotaxSubmission();
        abandoned.connectionId = connection.id;
        abandoned.organizationId = organization.id;
        await abandoned.save();
        await BelcotaxSubmission.update()
            .set('createdAt', new Date(Date.now() - 2 * BelcotaxSubmission.abandonedAfter))
            .where('id', abandoned.id)
            .update();

        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
        await abandoned.refresh();
        expect(abandoned.status).toBe(BelcotaxSubmissionStatus.Failed);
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
        expect(await isBelcotaxUpToDate(first)).toBe(true);

        BelcotaxMockBulks.inProgressPolls = 0;
        const next = await submitAndAccept();
        expect(next.documents.map((d) => d.documentId)).toEqual([second.id]);
    });

    async function makeOlder(submission: BelcotaxSubmission, ms: number) {
        await BelcotaxSubmission.update()
            .set('createdAt', new Date(Date.now() - ms))
            .where('id', submission.id)
            .update();
        await submission.refresh();
    }

    const hour = 60 * 60 * 1000;

    test('a bulk that another server started at the same time is not sent twice', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const other = new BelcotaxSubmission();
        other.connectionId = connection.id;
        other.organizationId = organization.id;
        // The other server saves its bulk after this one looked for a bulk in progress
        const getInProgress = vi
            .spyOn(BelcotaxSubmission, 'getInProgress')
            .mockImplementationOnce(async () => {
                await other.save();
                return null;
            });
        TestUtils.scheduleAfterThisTest(() => getInProgress.mockRestore());

        await expect(BelcotaxSubmissionService.submit(connection, organization.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'belcotax_submission_in_progress' }),
        );

        expect(BelcotaxMockBulks.files).toHaveLength(0);
        expect((await reload(document)).belcotaxHash).toBeNull();
        const submissions = await BelcotaxSubmission.select()
            .where('connectionId', connection.id)
            .fetch();
        expect(submissions.map((s) => s.id)).toEqual([other.id]);
    });

    test('no other server can start a bulk while this one is built', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        const build = BelcotaxSubmissionService.buildBulk.bind(BelcotaxSubmissionService);
        const claimed: boolean[] = [];
        const buildBulk = vi
            .spyOn(BelcotaxSubmissionService, 'buildBulk')
            .mockImplementation(async (...args) => {
                claimed.push(!!(await BelcotaxSubmission.getInProgress(connection.id)));
                return await build(...args);
            });
        TestUtils.scheduleAfterThisTest(() => buildBulk.mockRestore());

        await submitAndAccept();
        // The first one only looks whether there is anything to send
        expect(claimed).toEqual([false, true]);
    });

    test.each(['nothing is left to send', 'building fails'])(
        'the connection is not blocked when %s',
        async (reason) => {
            const template = await createBelcotaxTemplate(organization.id);
            await createBelcotaxDocument(template);
            const build = BelcotaxSubmissionService.buildBulk.bind(BelcotaxSubmissionService);
            const buildBulk = vi
                .spyOn(BelcotaxSubmissionService, 'buildBulk')
                .mockImplementationOnce(build)
                .mockImplementationOnce(async () => {
                    if (reason === 'building fails') {
                        throw new Error('Building failed');
                    }
                    return null;
                });
            TestUtils.scheduleAfterThisTest(() => buildBulk.mockRestore());

            const submit = BelcotaxSubmissionService.submit(connection, organization.id);
            if (reason === 'building fails') {
                await expect(submit).rejects.toThrow('Building failed');
            } else {
                expect(await submit).toBeNull();
            }
            expect(await BelcotaxSubmission.getInProgress(connection.id)).toBeNull();
            await submitAndAccept();
        },
    );

    test('a bulk Belcotax accepted after more than 24 hours is accepted', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        BelcotaxMockBulks.inProgressPolls = 0;

        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        await makeOlder(submission, 25 * hour);
        await BelcotaxSubmissionService.poll(submission);

        expect(submission.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect((await reload(document)).belcotaxHash).toBe(await getBelcotaxExpectedHash(document));
        expect(await developerMails(submission)).toHaveLength(0);
    });

    test('a bulk Belcotax still checks after more than 24 hours fails', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        BelcotaxMockBulks.inProgressPolls = 10;

        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        await makeOlder(submission, 25 * hour);
        await BelcotaxSubmissionService.poll(submission);

        expect(submission.status).toBe(BelcotaxSubmissionStatus.Failed);
        // Belcotax can still accept it later
        expect((await reload(document)).belcotaxHash).toBe(Document.belcotaxUnknownHash);
        const mails = await developerMails(submission);
        expect(mails.map((m) => m.subject)).toEqual(['Belcotax: geen resultaat binnen 24 uur']);
    });

    /**
     * The process stopped while sending, before Belcotax answered with a bulk id. Without `sent`, it stopped before the
     * documents were marked and the bulk left.
     */
    async function createUnfinishedSubmission(document: Document, { sent = true } = {}) {
        const submission = new BelcotaxSubmission();
        submission.connectionId = connection.id;
        submission.organizationId = organization.id;
        submission.documents = [
            BelcotaxSubmittedDocument.create({
                documentId: document.id,
                hash: await getBelcotaxExpectedHash(document),
                previousHash: document.belcotaxHash,
            }),
        ];
        await submission.save();
        if (sent) {
            await Document.update()
                .set('belcotaxHash', Document.belcotaxUnknownHash)
                .where('id', document.id)
                .update();
        }
        return submission;
    }

    test('a submission that stopped while sending blocks the connection for an hour', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const unfinished = await createUnfinishedSubmission(document);
        await makeOlder(unfinished, 10 * 60 * 1000);

        expect((await BelcotaxSubmission.getInProgress(connection.id))?.id).toBe(unfinished.id);
        await expect(BelcotaxSubmissionService.submit(connection, organization.id)).rejects.toThrow(
            STExpect.errorWithCode('belcotax_submission_in_progress'),
        );
    });

    test('a submission that stopped while sending fails after an hour and is sent again', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const unfinished = await createUnfinishedSubmission(document);
        await makeOlder(unfinished, 2 * hour);

        expect(await BelcotaxSubmission.getInProgress(connection.id)).toBeNull();
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            submissionInProgress: false,
        });

        const submission = await submitAndAccept();
        await unfinished.refresh();
        expect(unfinished.status).toBe(BelcotaxSubmissionStatus.Failed);
        expect(submission.documents.map((d) => d.documentId)).toEqual([document.id]);
        expect(await isBelcotaxUpToDate(document)).toBe(true);

        await unfinished.refresh();
        expect(unfinished.status).toBe(BelcotaxSubmissionStatus.Failed);
        expect(unfinished.finishedAt).not.toBeNull();
        const mails = await developerMails(unfinished);
        expect(mails.map((m) => m.subject)).toEqual([
            'Belcotax: zending onderbroken tijdens het doorsturen',
        ]);
    });

    test('a document deleted after its bulk stopped while sending is cancelled', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const unfinished = await createUnfinishedSubmission(document);
        await makeOlder(unfinished, 2 * hour);

        await template.deleteDocument(document);

        const submission = await submitAndAccept();
        expect(sentLines(0)).toEqual([{ $s: 'urn:f:x:1', k: key(template, document) }]);
        expect(submission.documents).toEqual([
            expect.objectContaining({ documentId: document.id, hash: null }),
        ]);
        await unfinished.refresh();
        expect(unfinished.status).toBe(BelcotaxSubmissionStatus.Failed);
    });

    test('an expired connection does not fail a bulk another poll already accepted', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        const stale = (await BelcotaxSubmission.getByID(submission.id))!;
        await BelcotaxSubmissionService.poll(submission);
        expect(submission.status).toBe(BelcotaxSubmissionStatus.Accepted);

        connection.refreshToken = null;
        await connection.save();
        await BelcotaxSubmissionService.poll(stale);

        expect(stale.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect((await reload(document)).belcotaxHash).toBe(await getBelcotaxExpectedHash(document));
    });

    test('polling a submission that was deleted with its connection does nothing', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        const submission = (await BelcotaxSubmissionService.submit(connection, organization.id))!;
        await connection.delete();

        await expect(BelcotaxSubmissionService.poll(submission)).resolves.toBeUndefined();
        expect(await BelcotaxSubmission.getByID(submission.id)).toBeUndefined();
    });

    test('a submission that stopped before it was sent cancels nothing', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const unfinished = await createUnfinishedSubmission(document, { sent: false });
        await makeOlder(unfinished, 2 * hour);

        await template.deleteDocument(document);

        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();
        await unfinished.refresh();
        expect(unfinished.status).toBe(BelcotaxSubmissionStatus.Failed);
        expect((await reload(document)).belcotaxHash).toBeNull();
        expect(BelcotaxMockBulks.files).toHaveLength(0);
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
        expect(await isBelcotaxUpToDate(incomplete)).toBe(false);
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            pendingCount: 1,
            problemCount: 1,
        });
    });

    test('a certificate from before the checks that Belcotax would refuse becomes incomplete', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const valid = await createBelcotaxDocument(template);
        const wrongNumber = { 'member.nationalRegisterNumber': '18.05.05-123.00' };
        const invalid = await createBelcotaxDocument(template, wrongNumber);
        const locked = await createBelcotaxDocument(template, wrongNumber);
        await Document.update()
            .set('status', DocumentStatus.Published)
            .where('templateId', template.id)
            .update();
        await Document.update().set('isLocked', true).where('id', locked.id).update();

        const submission = await submitAndAccept();
        expect(submission.documents.map((d) => d.documentId)).toEqual([valid.id]);
        expect((await reload(valid)).status).toBe(DocumentStatus.Published);
        expect((await reload(invalid)).status).toBe(DocumentStatus.MissingData);
        expect((await reload(locked)).status).toBe(DocumentStatus.Published);
        expect(await BelcotaxDocumentStateService.getTemplateStatus(template)).toMatchObject({
            problemCount: 1,
        });
    });

    test('a template without contact person sends nothing and is not mailed to the developers', async () => {
        // The administrators see and get mailed the missing answers of the template
        const template = await createBelcotaxTemplate(organization.id, {
            organiser: {
                ...belcotaxOrganiserAnswers,
                [FiscalOrganiserField.ContactFirstName]: '',
                [FiscalOrganiserField.ContactLastName]: '',
                [FiscalOrganiserField.Email]: '',
            },
        });
        const document = await createBelcotaxDocument(template);
        expect(document.status).toBe(DocumentStatus.Published);

        expect(await BelcotaxSubmissionService.submit(connection, organization.id)).toBeNull();

        expect(await isBelcotaxUpToDate(document)).toBe(false);
        const mails = (await EmailMocker.transactional.getSucceededEmails()).filter(
            (e) => e.subject.startsWith('Belcotax: ') && e.html?.includes(template.id),
        );
        expect(mails).toHaveLength(0);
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
        expect(await isBelcotaxUpToDate(document)).toBe(true);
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
