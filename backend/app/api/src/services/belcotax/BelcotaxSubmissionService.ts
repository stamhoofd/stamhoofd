import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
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

import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import type { BelcotaxFiche } from './BelcotaxJsonlService.js';
import { BelcotaxJsonlService } from './BelcotaxJsonlService.js';
import type { BelcotaxApi } from './connection/BelcotaxConnectionService.js';
import { BelcotaxConnectionService } from './connection/BelcotaxConnectionService.js';

/**
 * How long Belcotax takes to check the business rules is not documented
 */
const maximumValidationTime = 24 * 60 * 60 * 1000;

const submitTimeout = 2 * 60 * 1000;

type BelcotaxBulk = {
    jsonl: string;
    documents: BelcotaxSubmittedDocument[];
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
        // Without anything to send, the tokens are not refreshed
        if (!(await this.buildBulk(connection, organizationId, options))) {
            return null;
        }

        const submission = await BelcotaxConnectionService.run(
            connection,
            async (api) => {
                if (await BelcotaxSubmission.getInProgress(connection.id)) {
                    throw new SimpleError({
                        code: 'belcotax_submission_in_progress',
                        message: 'A bulk of this connection is still being checked by Belcotax',
                        human: $t(
                            'Belcotax controleert nog een vorige zending. Wacht op het resultaat voor je opnieuw doorstuurt.',
                        ),
                        statusCode: 409,
                    });
                }

                // Again inside the queue: the previous bulk may have changed what Belcotax has
                const bulk = await this.buildBulk(connection, organizationId, options);
                if (!bulk) {
                    return null;
                }

                const submission = new BelcotaxSubmission();
                submission.connectionId = connection.id;
                submission.organizationId = organizationId;
                submission.userId = options.userId ?? null;
                submission.documents = bulk.documents;
                await submission.save();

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

        for (const template of await this.getTemplates(connection, organizationId, templateId)) {
            const query = Document.select()
                .where('templateId', template.id)
                .andWhere(Document.whereBelcotaxPending());
            if (documentIds) {
                query.andWhere('id', documentIds);
            }
            const pending = await query.orderBy('id').fetch();

            // Incomplete documents are shown as a problem, Belcotax would refuse the whole bulk for them
            const toSend = pending.filter(
                (d) => d.belcotaxExpectedHash !== null && d.status !== DocumentStatus.MissingData,
            );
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
                if (templateIssues.length > 0 || mappingErrors.length > 0) {
                    console.error(
                        `Belcotax: skipped documents of template ${template.id}: ${templateIssues.length} template issues, mapping errors in documents ${mappingErrors.map((i) => i.documentId ?? 'template').join(', ')}`,
                    );
                }
                if (templateIssues.length === 0 && build.fiches.length > 0) {
                    resources.push(...build.resources);
                    for (const fiche of build.fiches) {
                        fiches.push(fiche);
                        documents.push(
                            BelcotaxSubmittedDocument.create({
                                documentId: fiche.documentId,
                                hash: fiche.hash,
                            }),
                        );
                    }
                }
            }

            for (const document of pending) {
                if (document.belcotaxExpectedHash === null && document.belcotaxHash !== null) {
                    cancellations.push(
                        BelcotaxJsonlService.buildCancellation(
                            BelcotaxDocument.ficheKey(template.year, document.id),
                        ),
                    );
                    documents.push(
                        BelcotaxSubmittedDocument.create({ documentId: document.id, hash: null }),
                    );
                }
            }
        }

        if (documents.length === 0) {
            return null;
        }
        return { jsonl: BelcotaxJsonlService.toJsonl(resources, fiches, cancellations), documents };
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
            console.error(
                `Belcotax submission ${submission.id} could not be sent: ${e instanceof Error ? e.message : String(e)}`,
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
            await this.reject(submission, response.json);
            return;
        }

        console.error(`Belcotax refused submission ${submission.id} with HTTP ${response.status}`);
        await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
            errorMessage: $t('Belcotax weigerde de zending (HTTP {status}).', {
                status: response.status.toString(),
            }),
        });
    }

    static async poll(submission: BelcotaxSubmission) {
        const bulkId = submission.bulkId;
        if (submission.status !== BelcotaxSubmissionStatus.InProgress || !bulkId) {
            return;
        }

        if (Date.now() - submission.createdAt.getTime() > maximumValidationTime) {
            console.error(`Belcotax gave no result for bulk ${bulkId} within 24 hours`);
            await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
                errorMessage: $t('Belcotax gaf binnen 24 uur geen resultaat.'),
            });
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
                    submission.lastPolledAt = new Date();

                    const status =
                        response.status === 200 ? parseValidationStatus(response.json) : null;
                    if (status === 'accepted') {
                        await this.accept(submission);
                        return;
                    }
                    if (status === 'rejected') {
                        const feedback = await api.request({
                            method: 'GET',
                            path: path + '/feedback',
                        });
                        await this.reject(submission, feedback.json);
                        return;
                    }
                    await submission.save();
                },
                { userId: submission.userId },
            );
        } catch (e) {
            if (isSimpleError(e) && e.code === 'belcotax_connection_expired') {
                await this.finish(submission, BelcotaxSubmissionStatus.Failed, {
                    errorMessage: e.getHuman(),
                });
                return;
            }
            // FOD unreachable: the next poll tries again
            console.error(`Polling Belcotax bulk ${bulkId} failed`, e);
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
        })().catch((e) => {
            console.error('Following up Belcotax submission ' + submissionId + ' failed', e);
        });
    }

    /**
     * Exactly the hashes that were sent: a document that changed in the meantime stays pending
     */
    private static async accept(submission: BelcotaxSubmission) {
        for (const document of submission.documents) {
            await Document.update()
                .set('belcotaxHash', document.hash)
                .where('id', document.documentId)
                .update();
        }
        await this.finish(submission, BelcotaxSubmissionStatus.Accepted);
    }

    /**
     * Belcotax refuses the whole bulk, so nothing changes for the documents. A refusal means our checks or mapping
     * missed something, so it goes to the developers and not to the organization.
     */
    private static async reject(submission: BelcotaxSubmission, feedback: unknown) {
        const { count, titles } = describeFeedback(feedback);
        console.error(
            `Belcotax rejected bulk ${submission.bulkId ?? '(refused on submit)'} of submission ${submission.id}: ${count} issues (${titles.join(', ')})`,
        );
        await this.finish(submission, BelcotaxSubmissionStatus.Rejected, {
            errorMessage: $t('Belcotax weigerde de zending ({count} fouten).', {
                count: count.toString(),
            }),
        });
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
