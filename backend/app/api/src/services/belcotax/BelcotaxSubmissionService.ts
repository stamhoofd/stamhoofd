import { logs } from '@opentelemetry/api';
import {
    errorDiagnostics,
    isSimpleError,
    reportException,
    SimpleError,
} from '@stamhoofd/common-errors';
import {
    BelcotaxConnection,
    BelcotaxSubmission,
    Document,
    DocumentTemplate,
    Organization,
    Platform,
} from '@stamhoofd/models';
import type { BelcotaxJsonLine } from '@stamhoofd/structures';
import { BelcotaxDocument, DocumentStatus } from '@stamhoofd/structures';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import {
    BelcotaxSubmissionStatus,
    BelcotaxSubmittedDocument,
} from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { sleep } from '@stamhoofd/utility';

import type { BelcotaxReportIds } from './BelcotaxDeveloperReport.js';
import { BelcotaxDeveloperReport } from './BelcotaxDeveloperReport.js';
import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import type { BelcotaxFiche } from './BelcotaxJsonlService.js';
import { BelcotaxJsonlService } from './BelcotaxJsonlService.js';
import type { BelcotaxApi } from './connection/BelcotaxConnectionService.js';
import { BelcotaxConnectionService } from './connection/BelcotaxConnectionService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * How long Belcotax takes to check the business rules is not documented
 */
const maximumValidationTime = 24 * 60 * 60 * 1000;

const submitTimeout = 2 * 60 * 1000;

const UUID_PATTERN = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

/**
 * Documents of a template that were left out although they are complete: our generator does not agree with our checks.
 * Missing answers of the template are not in here: the administrators see and get mailed those.
 */
type BelcotaxSkippedDocuments = {
    organizationId: string;
    templateId: string;
    templateMappingErrorCount: number;
    documentIds: string[];
};

type BelcotaxBulk = {
    jsonl: string;
    documents: BelcotaxSubmittedDocument[];
    skipped: BelcotaxSkippedDocuments[];
};

type BelcotaxValidationStatus = 'accepted' | 'rejected' | 'inProgress';

/**
 * The OpenAPI says `accepted | rejected | inProgress`, the PDF IN PROGRESS / ACCEPTED / REJECTED
 */
function parseValidationStatus(json: unknown): BelcotaxValidationStatus | null {
    const status = (json as { status?: unknown } | null)?.status;
    if (typeof status !== 'string') {
        return null;
    }
    switch (status.replace(/[\s_-]+/g, '').toLowerCase()) {
        case 'accepted':
            return 'accepted';
        case 'rejected':
            return 'rejected';
        case 'inprogress':
            return 'inProgress';
    }
    return null;
}

/**
 * `Feedback` of the bulk API (schemas/openapi.yml): with HTTP 400 for format errors on submit, and from
 * `/validations/last/feedback` for business errors
 */
function isFeedback(json: unknown): json is { issues?: unknown } {
    return (json as { type?: unknown } | null)?.type === 'urn:problem-type:belcotax:feedback';
}

/**
 * The ids in the keys of the lines Belcotax refused: of a document (its fiche, debtor or child), or of a template (its
 * organiser, contact person or certifier). Format errors only have a line number, so those need the lines of the bulk.
 */
function getRefusedIds(json: unknown, jsonl: string | null): Set<string> {
    const issues = isFeedback(json) && Array.isArray(json.issues) ? json.issues : [];
    const lines = jsonl?.split('\n') ?? [];
    const ids = new Set<string>();
    for (const issue of issues as Record<string, unknown>[]) {
        const line = typeof issue?.line === 'number' ? lines[issue.line - 1] : undefined;
        const key = issue?.key ?? (line ? (JSON.parse(line) as BelcotaxJsonLine).k : null);
        const id = typeof key === 'string' ? UUID_PATTERN.exec(key)?.[0] : undefined;
        if (id) {
            ids.add(id);
        }
    }
    return ids;
}

/**
 * The titles of the issues are codes such as checkNumberOfDays86. The details can quote the data that was sent.
 */
function describeFeedback(json: unknown) {
    const issues = isFeedback(json) && Array.isArray(json.issues) ? json.issues : [];
    const titles = new Set<string>();
    for (const issue of issues as Record<string, unknown>[]) {
        const title = typeof issue?.title === 'string' ? issue.title : '';
        const type = typeof issue?.type === 'string' ? issue.type : '';
        titles.add(title || type.split(':').pop() || 'unknown');
    }
    return { count: issues.length, titles: [...titles] };
}

/**
 * Sends what Belcotax should have but does not have yet: the fiches of complete documents whose expected hash differs
 * from what Belcotax accepted, and the cancellations of fiches it should no longer have. One bulk per connection and
 * organization, and only one bulk per connection at a time.
 */
export class BelcotaxSubmissionService {
    /**
     * Polls after a submission. Without a restart in between, these give the result within about 12 minutes.
     */
    static followUpDelays = [
        2_000, 3_000, 5_000, 10_000, 20_000, 30_000, 60_000, 60_000, 120_000, 120_000, 300_000,
    ];

    /**
     * Null when nothing has to be sent. Refuses while a bulk of the same connection is still being checked: Belcotax
     * handles the bulks of one sender one after the other, and a second bulk could undo the first.
     */
    static async submit(
        connection: BelcotaxConnection,
        organizationId: string | null,
        options: {
            documentIds?: string[];
            templateId?: string;
            userId?: string | null;
            followUp?: boolean;
        } = {},
    ): Promise<BelcotaxSubmission | null> {
        // Also when nothing is pending, so a bulk that stopped before it was sent does not stay in progress
        await this.closeAbandoned(connection);

        // Without anything to send, the tokens are not refreshed
        if (!(await this.buildBulk(connection, organizationId, options))) {
            return null;
        }

        const submission = await BelcotaxConnectionService.run(
            connection,
            async (api) => {
                if (await BelcotaxSubmission.getInProgress(connection.id)) {
                    throw this.inProgressError();
                }

                // The queue only covers this server. Saved before the bulk is built, so no other server can change what
                // Belcotax has in the meantime.
                const submission = new BelcotaxSubmission();
                submission.connectionId = connection.id;
                submission.organizationId = organizationId;
                submission.userId = options.userId ?? null;
                await submission.save();

                let bulk: BelcotaxBulk | null = null;
                try {
                    if (await BelcotaxSubmission.getInProgress(connection.id, submission.id)) {
                        throw this.inProgressError();
                    }
                    // Again inside the queue: the previous bulk may have changed what Belcotax has
                    bulk = await this.buildBulk(connection, organizationId, options);
                } finally {
                    if (!bulk) {
                        await submission.delete();
                    }
                }
                if (!bulk) {
                    return null;
                }
                submission.documents = bulk.documents;
                await submission.save();
                await this.markUnknown(submission);
                await this.reportSkipped(connection, bulk.skipped, submission);

                await this.send(api, submission, bulk.jsonl);
                return submission;
            },
            { userId: options.userId ?? null },
        );

        if (
            options.followUp !== false &&
            submission?.status === BelcotaxSubmissionStatus.InProgress &&
            submission.bulkId
        ) {
            this.followUp(submission.id);
        }
        return submission;
    }

    private static inProgressError() {
        return new SimpleError({
            code: 'belcotax_submission_in_progress',
            message: 'A bulk of this connection is still being checked by Belcotax',
            human: $t(
                'Belcotax controleert nog een vorige zending. Wacht op het resultaat voor je opnieuw doorstuurt.',
            ),
            statusCode: 409,
        });
    }

    /**
     * The templates this connection sends: those of the organization with its company number, or for the platform
     * connection those without company number of every organization that has the feature
     */
    static async getTemplates(
        connection: BelcotaxConnection,
        organizationId: string | null,
        templateId?: string,
    ) {
        const query = DocumentTemplate.select().where('year', BelcotaxJsonlService.supportedYears);
        if (organizationId !== null) {
            query.andWhere('organizationId', organizationId);
        }
        if (templateId !== undefined) {
            query.andWhere('id', templateId);
        }
        const templates = (await query.fetch()).filter((t) =>
            BelcotaxDocumentStateService.isSentToBelcotax(t),
        );

        const enabled = await this.getEnabledOrganizationIds(
            templates.map((t) => t.organizationId),
        );
        const result: DocumentTemplate[] = [];
        for (const template of templates) {
            if (!enabled.has(template.organizationId)) {
                continue;
            }
            const templateConnection = await BelcotaxConnection.getForTemplate(template);
            if (templateConnection?.id === connection.id) {
                result.push(template);
            }
        }
        return result;
    }

    static async getEnabledOrganizationIds(organizationIds: string[]) {
        const ids = [...new Set(organizationIds)];
        const platform = await Platform.getSharedStruct();
        if (platform.config.featureFlags.includes(BelcotaxFeatureFlag)) {
            return new Set(ids);
        }
        const organizations = ids.length ? await Organization.getByIDs(...ids) : [];
        return new Set(
            organizations
                .filter((o) => o.privateMeta.featureFlags.includes(BelcotaxFeatureFlag))
                .map((o) => o.id),
        );
    }

    static async buildBulk(
        connection: BelcotaxConnection,
        organizationId: string | null,
        { documentIds, templateId }: { documentIds?: string[]; templateId?: string } = {},
    ): Promise<BelcotaxBulk | null> {
        if (documentIds && documentIds.length === 0) {
            return null;
        }

        const resources: BelcotaxJsonLine[] = [];
        const fiches: BelcotaxFiche[] = [];
        const cancellations: BelcotaxJsonLine[] = [];
        const documents: BelcotaxSubmittedDocument[] = [];
        const skipped: BelcotaxSkippedDocuments[] = [];

        for (const template of await this.getTemplates(connection, organizationId, templateId)) {
            const toSend: Document[] = [];
            const toCancel: Document[] = [];
            for await (const pending of BelcotaxDocumentStateService.getPendingDocuments(template, {
                documentIds,
            })) {
                for (const { document, expectedHash, refused } of pending) {
                    // Only sent again when an administrator chooses this document
                    if (refused && !documentIds) {
                        continue;
                    }
                    if (expectedHash === null) {
                        toCancel.push(document);
                    } else if (document.status !== DocumentStatus.MissingData) {
                        // Incomplete documents are shown as a problem, Belcotax would refuse the whole bulk for them
                        toSend.push(document);
                    }
                }
            }

            if (toSend.length > 0) {
                const build = BelcotaxJsonlService.build(
                    {
                        id: template.id,
                        year: template.year,
                        fieldAnswers: template.settings.fieldAnswers,
                    },
                    toSend.map((d) => ({ id: d.id, fieldAnswers: d.data.fieldAnswers })),
                );
                const templateIssues = build.issues.filter((i) => i.documentId === null);
                const mappingErrors = build.issues.filter((i) => i.isMappingError);
                if (mappingErrors.length > 0) {
                    skipped.push({
                        organizationId: template.organizationId,
                        templateId: template.id,
                        templateMappingErrorCount: mappingErrors.filter(
                            (i) => i.documentId === null,
                        ).length,
                        documentIds: [
                            ...new Set(
                                mappingErrors.flatMap((i) => (i.documentId ? [i.documentId] : [])),
                            ),
                        ],
                    });
                }
                await this.markIncomplete(
                    build.issues.flatMap((i) =>
                        i.documentId && !i.isMappingError ? [i.documentId] : [],
                    ),
                );
                if (templateIssues.length === 0 && build.fiches.length > 0) {
                    resources.push(...build.resources);
                    const previous = new Map(toSend.map((d) => [d.id, d.belcotaxHash]));
                    for (const fiche of build.fiches) {
                        fiches.push(fiche);
                        documents.push(
                            BelcotaxSubmittedDocument.create({
                                documentId: fiche.documentId,
                                hash: fiche.hash,
                                previousHash: previous.get(fiche.documentId) ?? null,
                            }),
                        );
                    }
                }
            }

            for (const document of toCancel) {
                cancellations.push(
                    BelcotaxJsonlService.buildCancellation(
                        BelcotaxDocument.ficheKey(template.year, document.id),
                    ),
                );
                documents.push(
                    BelcotaxSubmittedDocument.create({
                        documentId: document.id,
                        hash: null,
                        previousHash: document.belcotaxHash,
                    }),
                );
            }
        }

        if (documents.length === 0) {
            // Only reported here when nothing is sent: a bulk that is sent is built again in the queue
            // and reported with its submission
            await this.reportSkipped(connection, skipped, null);
            return null;
        }
        return {
            jsonl: BelcotaxJsonlService.toJsonl(resources, fiches, cancellations),
            documents,
            skipped,
        };
    }

    /**
     * Certificates that were last built before they were checked for Belcotax can still be published while Belcotax
     * would refuse them. Incomplete, the administrators see and get mailed that they have to be corrected.
     */
    private static async markIncomplete(documentIds: string[]) {
        if (documentIds.length === 0) {
            return;
        }
        await Document.update()
            .set('status', DocumentStatus.MissingData)
            .where('id', [...new Set(documentIds)])
            .where('status', DocumentStatus.Published)
            .where('isLocked', false)
            .update();
    }

    private static async reportSkipped(
        connection: BelcotaxConnection,
        skipped: BelcotaxSkippedDocuments[],
        submission: BelcotaxSubmission | null,
    ) {
        for (const s of skipped) {
            await BelcotaxDeveloperReport.report(
                'attesten overgeslagen',
                {
                    organizationId: s.organizationId,
                    connectionId: connection.id,
                    submissionId: submission?.id,
                    templateId: s.templateId,
                    documentIds: s.documentIds,
                },
                [
                    ...(s.templateMappingErrorCount > 0
                        ? [
                              `De gegevens van het sjabloon konden niet omgezet worden (${s.templateMappingErrorCount} fouten): geen enkel attest ervan werd verstuurd.`,
                          ]
                        : []),
                    ...(s.documentIds.length > 0
                        ? ['Deze documenten konden niet omgezet worden naar een fiche.']
                        : []),
                ],
            );
        }
    }

    private static reportIds(submission: BelcotaxSubmission): BelcotaxReportIds {
        return {
            organizationId: submission.organizationId,
            connectionId: submission.connectionId,
            submissionId: submission.id,
            bulkId: submission.bulkId,
        };
    }

    private static async send(api: BelcotaxApi, submission: BelcotaxSubmission, jsonl: string) {
        const form = new FormData();
        form.append(
            'content',
            new Blob([jsonl], { type: 'application/jsonl' }),
            `${submission.id}.jsonl`,
        );

        let response: Awaited<ReturnType<BelcotaxApi['request']>>;
        try {
            response = await api.request({
                method: 'POST',
                path: '/bulks/submit',
                body: form,
                timeout: submitTimeout,
            });
        } catch (e) {
            await BelcotaxDeveloperReport.report(
                'zending kon niet verstuurd worden',
                this.reportIds(submission),
                [BelcotaxDeveloperReport.describeError(e)],
            );
            await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
                errorMessage: $t('Belcotax kon niet bereikt worden.'),
            });
            return;
        }

        const json = response.json as { id?: unknown } | null;
        if (
            response.status === 200 &&
            (typeof json?.id === 'string' || typeof json?.id === 'number')
        ) {
            submission.bulkId = String(json.id);
            await submission.save();
            return;
        }

        if (response.status === 400 && isFeedback(response.json)) {
            await this.reject(submission, response.json, jsonl);
            return;
        }

        await BelcotaxDeveloperReport.report(
            `onverwachte HTTP-status ${response.status} op een zending`,
            this.reportIds(submission),
        );
        await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
            errorMessage: $t('Belcotax weigerde de zending (HTTP {status}).', {
                status: response.status.toString(),
            }),
        });
    }

    /**
     * We do not know whether Belcotax received the bulk, so the documents are sent again
     */
    private static async closeAbandoned(connection: BelcotaxConnection) {
        for (const submission of await BelcotaxSubmission.getAbandoned(connection.id)) {
            await BelcotaxDeveloperReport.report(
                'zending onderbroken tijdens het doorsturen',
                this.reportIds(submission),
            );
            await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
                errorMessage: $t('Het doorsturen naar Belcotax werd onderbroken.'),
            });
        }
    }

    private static isOverdue(submission: BelcotaxSubmission) {
        return Date.now() - submission.createdAt.getTime() > maximumValidationTime;
    }

    private static async failIfOverdue(submission: BelcotaxSubmission) {
        if (!this.isOverdue(submission)) {
            return false;
        }
        await BelcotaxDeveloperReport.report(
            'geen resultaat binnen 24 uur',
            this.reportIds(submission),
        );
        await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
            errorMessage: $t('Belcotax gaf binnen 24 uur geen resultaat.'),
        });
        return true;
    }

    /**
     * Belcotax is asked first, also after 24 hours: the next poll after the follow-ups is the next night, and a
     * bulk it accepted in the meantime must not be sent again
     */
    static async poll(submission: BelcotaxSubmission) {
        const bulkId = submission.bulkId;
        if (submission.status !== BelcotaxSubmissionStatus.InProgress || !bulkId) {
            return;
        }

        const connection = await BelcotaxConnection.getByID(submission.connectionId);
        try {
            if (!connection) {
                throw BelcotaxConnectionService.expiredError();
            }
            await BelcotaxConnectionService.run(
                connection,
                async (api) => {
                    await submission.refresh();
                    if (submission.status !== BelcotaxSubmissionStatus.InProgress) {
                        return;
                    }

                    const path = `/bulks/${encodeURIComponent(bulkId)}/validations/last`;
                    const response = await api.request({ method: 'GET', path });
                    const status =
                        response.status === 200 ? parseValidationStatus(response.json) : null;
                    // Before the submission changes: a request that fails leaves it as it was, so it can be refreshed
                    const feedback =
                        status === 'rejected'
                            ? await api.request({ method: 'GET', path: path + '/feedback' })
                            : null;
                    submission.lastPolledAt = new Date();

                    if (status === 'accepted') {
                        await this.accept(submission);
                        return;
                    }
                    // Without the feedback we do not know which certificates to leave out of the next bulk, so the next
                    // poll asks it again
                    if (
                        feedback &&
                        ((feedback.status === 200 && feedback.json !== null) ||
                            this.isOverdue(submission))
                    ) {
                        await this.reject(submission, feedback.json);
                        return;
                    }
                    if (await this.failIfOverdue(submission)) {
                        return;
                    }
                    await submission.save();
                },
                { userId: submission.userId },
            );
        } catch (e) {
            if (isSimpleError(e) && e.code === 'belcotax_connection_expired') {
                // Deleted together with its connection
                if (!(await BelcotaxSubmission.getByID(submission.id))) {
                    return;
                }
                // Another poll may have finished it in the meantime
                await submission.refresh();
                if (submission.status === BelcotaxSubmissionStatus.InProgress) {
                    await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
                        errorMessage: e.getHuman(),
                    });
                }
                return;
            }
            // FOD unreachable: the next poll tries again
            void reportException({
                error: e,
                boundary: 'backend.belcotax.poll_submission',
                logger,
                body: 'Polling a Belcotax bulk failed',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
        }
    }

    /**
     * Runs in this process; a submission that is still in progress after a restart is polled again by the cron
     */
    static followUp(submissionId: string) {
        const delays = [...this.followUpDelays];
        (async () => {
            for (const delay of delays) {
                await sleep(delay);
                const submission = await BelcotaxSubmission.getByID(submissionId);
                if (submission?.status !== BelcotaxSubmissionStatus.InProgress) {
                    return;
                }
                await this.poll(submission);
            }
        })().catch(async (e) => {
            const submission = await BelcotaxSubmission.getByID(submissionId).catch(() => null);
            await BelcotaxDeveloperReport.report(
                'opvolgen van een zending mislukt',
                submission
                    ? this.reportIds(submission)
                    : { organizationId: undefined, submissionId },
                [BelcotaxDeveloperReport.describeError(e)],
            );
        });
    }

    /**
     * Before the bulk leaves: from then on Belcotax may have it, also when the process stops or the request fails
     */
    private static async markUnknown(submission: BelcotaxSubmission) {
        const documentIds = submission.documents.map((d) => d.documentId);
        if (documentIds.length > 0) {
            await Document.update()
                .set('belcotaxHash', Document.belcotaxUnknownHash)
                .where('id', documentIds)
                .update();
        }
    }

    /**
     * Exactly the hashes that were sent: a document that changed in the meantime stays pending
     */
    private static async accept(submission: BelcotaxSubmission) {
        for (const document of submission.documents) {
            await Document.update()
                .set('belcotaxHash', document.hash)
                .set('belcotaxRefusedHash', null)
                .where('id', document.documentId)
                .update();
        }
        await this.finish(submission, BelcotaxSubmissionStatus.Accepted);
    }

    /**
     * Belcotax refuses the whole bulk, so the documents get back what Belcotax had before. A refusal means our checks
     * or mapping missed something, so it goes to the developers and not to the organization. The documents Belcotax
     * named are kept out of the next bulks, so those no longer hold up the others.
     */
    private static async reject(
        submission: BelcotaxSubmission,
        feedback: unknown,
        jsonl: string | null = null,
    ) {
        for (const document of submission.documents) {
            await Document.update()
                .set('belcotaxHash', document.previousHash)
                .where('id', document.documentId)
                .where('belcotaxHash', Document.belcotaxUnknownHash)
                .update();
        }
        await this.markRefused(submission, getRefusedIds(feedback, jsonl));
        const { count, titles } = describeFeedback(feedback);
        await BelcotaxDeveloperReport.report('zending geweigerd', this.reportIds(submission), [
            submission.bulkId ? 'Geweigerd na controle' : 'Geweigerd bij het doorsturen',
            'Aantal fouten: ' + count,
            'Soorten fouten: ' + titles.join(', '),
        ]);
        await this.finish(submission, BelcotaxSubmissionStatus.Rejected, {
            errorMessage: $t('Belcotax weigerde de zending ({count} fouten).', {
                count: count.toString(),
            }),
        });
    }

    /**
     * Whether Belcotax rejected the bulk and named the documents it refused, so the others can be sent without them
     */
    static async hasRefusedDocuments(submission: BelcotaxSubmission) {
        if (submission.status !== BelcotaxSubmissionStatus.Rejected) {
            return false;
        }
        return !!(await Document.select('id')
            .where(
                'id',
                submission.documents.map((d) => d.documentId),
            )
            .andWhere('belcotaxRefusedHash', '!=', null)
            .first(false));
    }

    private static async markRefused(submission: BelcotaxSubmission, refusedIds: Set<string>) {
        if (refusedIds.size === 0) {
            return;
        }
        const documents = await Document.select('id', 'templateId')
            .where(
                'id',
                submission.documents.map((d) => d.documentId),
            )
            .fetch();
        const templateIds = new Map(documents.map((d) => [d.id, d.templateId]));
        for (const { documentId, hash } of submission.documents) {
            const templateId = templateIds.get(documentId);
            // Without its organiser or contact person no fiche of a template is accepted, but it can be cancelled
            const refused =
                refusedIds.has(documentId) ||
                (hash !== null && templateId !== undefined && refusedIds.has(templateId));
            if (refused) {
                await Document.update()
                    .set('belcotaxRefusedHash', hash ?? Document.belcotaxCancellationHash)
                    .where('id', documentId)
                    .update();
            }
        }
    }

    private static async finish(
        submission: BelcotaxSubmission,
        status: BelcotaxSubmissionStatus,
        { errorMessage = null }: { errorMessage?: string | null } = {},
    ) {
        submission.status = status;
        submission.errorMessage = errorMessage;
        submission.finishedAt = new Date();
        await submission.save();
    }
}
