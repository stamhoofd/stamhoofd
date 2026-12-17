import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import {
    BalanceItem,
    Document,
    Email,
    Invoice,
    Member,
    Order,
    Organization,
    Payment,
    Registration,
    RegistrationInvitation,
    User,
} from '@stamhoofd/models';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { DataRetentionAccountPlanner } from '../services/data-retention/DataRetentionAccountPlanner.js';
import { DataRetentionDocumentPlanner } from '../services/data-retention/DataRetentionDocumentPlanner.js';
import { DataRetentionEmailPlanner } from '../services/data-retention/DataRetentionEmailPlanner.js';
import { DataRetentionInvitationPlanner } from '../services/data-retention/DataRetentionInvitationPlanner.js';
import { DataRetentionMemberAnonymizer } from '../services/data-retention/DataRetentionMemberAnonymizer.js';
import { DataRetentionMemberDeleter } from '../services/data-retention/DataRetentionMemberDeleter.js';
import { DataRetentionOrderAnonymizer } from '../services/data-retention/DataRetentionOrderAnonymizer.js';
import type { PaymentGroupIds } from '../services/data-retention/DataRetentionPaymentDeleter.js';
import { DataRetentionPaymentDeleter } from '../services/data-retention/DataRetentionPaymentDeleter.js';
import { DataRetentionPaymentGroupLoader } from '../services/data-retention/DataRetentionPaymentGroupLoader.js';
import { DataRetentionRegistrationAnonymizer } from '../services/data-retention/DataRetentionRegistrationAnonymizer.js';
import { DataRetentionRegistrationDeleter } from '../services/data-retention/DataRetentionRegistrationDeleter.js';
import type { DeletionLogType } from '../services/DeletionLogService.js';
import { DeletionLogService } from '../services/DeletionLogService.js';
import { MemberDeletionService } from '../services/MemberDeletionService.js';
import { OrganizationAnonymizationService } from '../services/OrganizationAnonymizationService.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

const logger = logs.getLogger('@stamhoofd/backend');

let lastRunDate: number | null = null;

/**
 * Crons run at the same time: data retention (1 to 6 AM) writes to the log before it deletes or anonymizes, so a recent
 * entry of data retention can be one it is still working on. Replaying that one at the same time would e.g. split a
 * member twice. Those entries are replayed the next night.
 */
const REPLAY_AFTER_HOURS = 12;

/**
 * Ids per query when looking up which logged objects came back.
 */
const CHUNK_SIZE = 500;

function isWrittenByDataRetention(type: DeletionLogType) {
    return type !== 'member' && type !== 'organization';
}

registerTenantCron('replayDeletionLog', replayDeletionLogCron);

/**
 * Runs every night at 3 AM.
 */
export async function replayDeletionLogCron() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return;
    }

    const hour = now.getHours();

    // between 3 and 4 AM
    if (hour !== 3 && STAMHOOFD.environment !== 'development') {
        return;
    }

    lastRunDate = now.getDate();
    await replayDeletionLog(now, { dryRun: await AutomaticDeletionService.isDryRun() });
}

/**
 * Deleted members, registrations, invitations, documents, emails, accounts, payments, balance items and invoices, and anonymized members, orders and organizations come back when a database backup is restored.
 * This deletes them again. A dry run only logs what it would delete.
 */
export async function replayDeletionLog(now: Date, options: { dryRun?: boolean } = {}) {
    const keepAfter = new Date(now.getTime() - DeletionLogService.keepDays * 24 * 60 * 60 * 1000);
    const replayBefore = new Date(now.getTime() - REPLAY_AFTER_HOURS * 60 * 60 * 1000);
    // An id can be in several batches of the log, e.g. when it was deleted again after a restore
    const idsByType = new Map<DeletionLogType, Set<string>>();
    const idsOf = (type: DeletionLogType) => [...(idsByType.get(type) ?? [])];

    const entries = await DeletionLogService.getAll();
    const expired = entries.filter((entry) => entry.deletedAt < keepAfter);
    if (!options.dryRun) {
        // All entries of a batch have the same date, so they expire together
        await DeletionLogService.removeEntries(expired);
    }

    for (const entry of entries) {
        if (entry.deletedAt < keepAfter) {
            continue;
        }

        if (isWrittenByDataRetention(entry.type) && entry.deletedAt > replayBefore) {
            continue;
        }

        if (entry.type !== 'organization') {
            const ids = idsByType.get(entry.type) ?? new Set();
            ids.add(entry.id);
            idsByType.set(entry.type, ids);
            continue;
        }

        try {
            const organization = await Organization.getByID(entry.id);
            if (organization && !organization.anonymizedAt) {
                if (options.dryRun) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: '[Dry run] Would anonymize restored organization again',
                    });
                    continue;
                }
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Anonymizing restored organization again',
                });
                await OrganizationAnonymizationService.anonymize(organization);
            }
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.deletion_log.anonymize_organization',
                logger,
                body: 'Failed to anonymize restored organization',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
        }
    }

    const memberIds = idsOf('member');
    for (let i = 0; i < memberIds.length; i += CHUNK_SIZE) {
        const restored = await Member.select('id')
            .where('id', memberIds.slice(i, i + CHUNK_SIZE))
            .fetch();

        for (const { id } of restored) {
            if (options.dryRun) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: '[Dry run] Would delete restored member again',
                });
                continue;
            }

            try {
                const member = await Member.getByIdWithUsersAndRegistrations(id);
                if (member) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Deleting restored member again',
                    });
                    await MemberDeletionService.delete([member]);
                }
            } catch (e) {
                void reportException({
                    error: e,
                    boundary: 'backend.deletion_log.delete_member',
                    logger,
                    body: 'Failed to delete restored member',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }

    for (const { id } of await loadRestored(idsOf('retention-deleted-member'), (ids) =>
        Member.select('id').where('id', ids).fetch(),
    )) {
        await replay(options, 'delete restored member again (data retention)', () =>
            DataRetentionMemberDeleter.delete(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('anonymized-member'), (ids) =>
        Member.select('id').where('id', ids).where('anonymizedAt', null).fetch(),
    )) {
        await replay(options, 'anonymize restored member again', () =>
            DataRetentionMemberAnonymizer.anonymize(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('retention-deleted-registration'), (ids) =>
        Registration.select('id').where('id', ids).fetch(),
    )) {
        await replay(options, 'delete restored registration again (data retention)', () =>
            DataRetentionRegistrationDeleter.delete(id),
        );
    }

    // After the members: a restored member that is anonymized again already moves its registrations
    const anonymizedRegistrations = await loadRestored(idsOf('anonymized-registration'), (ids) =>
        Registration.select('id', 'memberId').where('id', ids).fetch(),
    );
    const activeMemberIds = new Set(
        (
            await loadRestored(
                [...new Set(anonymizedRegistrations.map((r) => r.memberId))],
                (ids) => Member.select('id').where('id', ids).where('anonymizedAt', null).fetch(),
            )
        ).map((m) => m.id),
    );
    for (const { id, memberId } of anonymizedRegistrations) {
        if (!activeMemberIds.has(memberId)) {
            continue;
        }
        await replay(options, 'move restored registration to an anonymized member again', () =>
            DataRetentionRegistrationAnonymizer.anonymize(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('retention-deleted-invitation'), (ids) =>
        RegistrationInvitation.select('id').where('id', ids).fetch(),
    )) {
        await replay(options, 'delete restored invitation again (data retention)', () =>
            DataRetentionInvitationPlanner.delete(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('anonymized-order'), (ids) =>
        Order.select('id').where('id', ids).where('anonymizedAt', null).fetch(),
    )) {
        await replay(options, 'anonymize restored order again', () =>
            DataRetentionOrderAnonymizer.anonymize(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('retention-deleted-document'), (ids) =>
        Document.select('id').where('id', ids).fetch(),
    )) {
        await replay(options, 'delete restored document again (data retention)', () =>
            DataRetentionDocumentPlanner.delete(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('retention-deleted-email'), (ids) =>
        Email.select('id').where('id', ids).fetch(),
    )) {
        await replay(options, 'delete restored email again (data retention)', () =>
            DataRetentionEmailPlanner.delete(id),
        );
    }

    for (const { id } of await loadRestored(idsOf('retention-deleted-user'), (ids) =>
        User.select('id').where('id', ids).fetch(),
    )) {
        await replay(options, 'delete restored account again (data retention)', () =>
            DataRetentionAccountPlanner.delete(id),
        );
    }

    await replayPaymentGroups(options, {
        invoiceIds: idsOf('retention-deleted-invoice'),
        paymentIds: idsOf('retention-deleted-payment'),
        balanceItemIds: idsOf('retention-deleted-balance-item'),
    });
}

/**
 * The rows of these ids that are in the database again, loaded CHUNK_SIZE ids at a time.
 */
async function loadRestored<T>(ids: string[], load: (ids: string[]) => Promise<T[]>): Promise<T[]> {
    const rows: T[] = [];
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        rows.push(...(await load(ids.slice(i, i + CHUNK_SIZE))));
    }
    return rows;
}

/**
 * The log only has the parts, so the restored parts are grouped again by their links. Each group is deleted
 * separately: a group that fails does not keep the others, and a restore of a month does not become one transaction.
 * The parts of a group are deleted together, so a restored invoice is deleted before its balance items.
 * A group that has a part that is not in the log (e.g. a payment linked since the restore) is kept, as data retention
 * itself would.
 */
async function replayPaymentGroups(options: { dryRun?: boolean }, ids: PaymentGroupIds) {
    const restoredIdsOf = async (
        list: string[],
        load: (ids: string[]) => Promise<{ id: string }[]>,
    ) => (await loadRestored(list, load)).map((row) => row.id);
    const restored: PaymentGroupIds = {
        invoiceIds: await restoredIdsOf(ids.invoiceIds, (chunk) =>
            Invoice.select('id').where('id', chunk).fetch(),
        ),
        paymentIds: await restoredIdsOf(ids.paymentIds, (chunk) =>
            Payment.select('id').where('id', chunk).fetch(),
        ),
        balanceItemIds: await restoredIdsOf(ids.balanceItemIds, (chunk) =>
            BalanceItem.select('id').where('id', chunk).fetch(),
        ),
    };
    if (
        restored.invoiceIds.length + restored.paymentIds.length + restored.balanceItemIds.length ===
        0
    ) {
        return;
    }

    const restoredIds = new Set([
        ...restored.invoiceIds,
        ...restored.paymentIds,
        ...restored.balanceItemIds,
    ]);
    const grouped = new Set<string>();
    const onlyRestored = (parts: { id: string }[]) =>
        parts.map((part) => part.id).filter((id) => restoredIds.has(id));
    for (const group of await DataRetentionPaymentGroupLoader.load(restored)) {
        if (group.tooLarge) {
            // Not every part was loaded: deleted below together with what is left
            continue;
        }
        const parts: PaymentGroupIds = {
            invoiceIds: onlyRestored(group.invoices),
            paymentIds: onlyRestored(group.payments),
            balanceItemIds: onlyRestored(group.balanceItems),
        };
        for (const id of [...parts.invoiceIds, ...parts.paymentIds, ...parts.balanceItemIds]) {
            grouped.add(id);
        }
        await replay(options, 'delete a restored payment group again (data retention)', () =>
            DataRetentionPaymentDeleter.delete(parts, { onlyIfUnchanged: true }),
        );
    }

    const rest: PaymentGroupIds = {
        invoiceIds: restored.invoiceIds.filter((id) => !grouped.has(id)),
        paymentIds: restored.paymentIds.filter((id) => !grouped.has(id)),
        balanceItemIds: restored.balanceItemIds.filter((id) => !grouped.has(id)),
    };
    if (rest.invoiceIds.length + rest.paymentIds.length + rest.balanceItemIds.length > 0) {
        await replay(
            options,
            'delete restored payments, balance items and invoices again (data retention)',
            () => DataRetentionPaymentDeleter.delete(rest),
        );
    }
}

async function replay(options: { dryRun?: boolean }, action: string, run: () => Promise<unknown>) {
    if (options.dryRun) {
        logger.emit({ severityNumber: SeverityNumber.WARN, body: '[Dry run] Would ' + action });
        return;
    }
    try {
        logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Going to ' + action });
        await run();
    } catch (e) {
        void reportException({
            error: e,
            boundary: 'backend.deletion_log.replay_data_retention',
            logger,
            body: 'Failed to ' + action,
            attributes: { errorType: errorDiagnostics(e).errorType },
        });
    }
}
