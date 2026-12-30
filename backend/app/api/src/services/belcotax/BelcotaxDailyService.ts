import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import { BelcotaxConnection, BelcotaxSubmission } from '@stamhoofd/models';
import { DocumentStatus } from '@stamhoofd/structures';
import { BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { sleep } from '@stamhoofd/utility';

import { BelcotaxMailService } from './BelcotaxMailService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';
import { BelcotaxConnectionService } from './connection/BelcotaxConnectionService.js';
import { WebmasterReport } from '../../helpers/WebmasterReport.js';
import { BelcotaxDeveloperReport } from './BelcotaxDeveloperReport.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Refresh tokens live 7 days. Refreshing a few days early leaves room for nights the cron did not run.
 */
const refreshBefore = 3 * 24 * 60 * 60 * 1000;

/**
 * Belcotax first checks the format and only then the content, and either one can refuse certificates
 */
const maximumAttempts = 3;

/**
 * The nightly run: sends what Belcotax should have for every connection, keeps connections alive that will need
 * to send automatic changes, and mails administrators what keeps certificates from being sent.
 */
export class BelcotaxDailyService {
    /**
     * The developers get one mail with every problem of the night
     */
    static async run() {
        await WebmasterReport.group('Belcotax nachtelijke run', async () => {
            await this.runNight();
        });
    }

    private static async runNight() {
        const connections = (await BelcotaxConnection.select().orderBy('createdAt').fetch()).filter(
            (c) => !c.hasAuthProblem,
        );

        // A bulk still in progress (for example after a restart) blocks a new one of the same connection
        const previous: BelcotaxSubmission[] = [];
        for (const connection of connections) {
            const submission = await BelcotaxSubmission.getInProgress(connection.id);
            if (submission) {
                previous.push(submission);
            }
        }
        await this.pollAll(previous);

        // What Belcotax refuses is left out of the next bulk, so the other certificates still go out this night
        let remaining = connections.filter(
            (c) => !previous.some((s) => s.connectionId === c.id && this.isOpen(s)),
        );
        for (let attempt = 0; attempt < maximumAttempts && remaining.length > 0; attempt++) {
            const sent = await this.sendAll(remaining);
            await this.pollAll(sent);
            const retry = new Set<string>();
            for (const submission of sent) {
                if (await BelcotaxSubmissionService.hasRefusedDocuments(submission)) {
                    retry.add(submission.connectionId);
                }
            }
            remaining = remaining.filter((c) => retry.has(c.id));
        }

        for (const connection of connections) {
            await this.keepAlive(connection.id);
        }

        await BelcotaxMailService.mailProblems();
    }

    /**
     * Every connection first, so the time Belcotax needs to check the bulks overlaps
     */
    private static async sendAll(connections: BelcotaxConnection[]) {
        const sent: BelcotaxSubmission[] = [];
        for (const connection of connections) {
            try {
                const submission = await BelcotaxSubmissionService.submit(
                    connection,
                    connection.organizationId,
                    { followUp: false },
                );
                if (submission) {
                    sent.push(submission);
                }
            } catch (e) {
                const current = await BelcotaxConnection.getByID(connection.id);
                if (!current) {
                    // Deleted by an administrator during the night
                    continue;
                }
                if (current.hasAuthProblem) {
                    // Not a bug: an administrator has to connect again
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'The nightly Belcotax bulk of a connection failed',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                    continue;
                }
                await BelcotaxDeveloperReport.report(
                    'nachtelijke zending mislukt',
                    { organizationId: connection.organizationId, connectionId: connection.id },
                    [BelcotaxDeveloperReport.describeError(e)],
                );
            }
        }
        return sent;
    }

    private static isOpen(submission: BelcotaxSubmission) {
        return submission.status === BelcotaxSubmissionStatus.InProgress;
    }

    /**
     * What is still in progress after the last delay is polled again the next night
     */
    private static async pollAll(submissions: BelcotaxSubmission[]) {
        for (const delay of BelcotaxSubmissionService.followUpDelays) {
            // One that is still being sent has nothing to poll yet
            const open = submissions.filter((s) => this.isOpen(s) && s.bulkId);
            if (open.length === 0) {
                return;
            }
            await sleep(delay);
            for (const submission of open) {
                await BelcotaxSubmissionService.poll(submission);
            }
        }
    }

    /**
     * Only for a template that still changes by itself. Other certificates only change by an edit of an
     * administrator, who is then asked to connect again when the connection expired.
     */
    private static async keepAlive(connectionId: string) {
        const connection = await BelcotaxConnection.getByID(connectionId);
        if (
            !connection ||
            connection.hasAuthProblem ||
            connection.validUntil.getTime() > Date.now() + refreshBefore
        ) {
            return;
        }
        const templates = await BelcotaxSubmissionService.getTemplates(
            connection,
            connection.organizationId,
        );
        if (
            !templates.some(
                (t) => t.status === DocumentStatus.Published && t.updatesEnabled && !t.deletedAt,
            )
        ) {
            return;
        }
        try {
            await BelcotaxConnectionService.run(connection, async () => {});
        } catch (e) {
            if (connection.hasAuthProblem) {
                // Not a bug: an administrator has to connect again
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Refreshing the tokens of a Belcotax connection failed',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
                return;
            }
            await BelcotaxDeveloperReport.report(
                'verlengen van een koppeling mislukt',
                { organizationId: connection.organizationId, connectionId: connection.id },
                [BelcotaxDeveloperReport.describeError(e)],
            );
        }
    }
}
