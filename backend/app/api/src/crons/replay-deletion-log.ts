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
    User,
} from '@stamhoofd/models';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { DataRetentionAccountPlanner } from '../services/data-retention/DataRetentionAccountPlanner.js';
import { DataRetentionDocumentPlanner } from '../services/data-retention/DataRetentionDocumentPlanner.js';
import { DataRetentionEmailPlanner } from '../services/data-retention/DataRetentionEmailPlanner.js';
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
 * Deleted members, registrations, documents, emails, accounts, payments, balance items and invoices, and anonymized members, orders and organizations come back when a database backup is restored.
 * This deletes them again. A dry run only logs what it would delete.
 */
export async function replayDeletionLog(now: Date, options: { dryRun?: boolean } = {}) {
    const keepAfter = new Date(now.getTime() - DeletionLogService.keepDays * 24 * 60 * 60 * 1000);
    const replayBefore = new Date(now.getTime() - REPLAY_AFTER_HOURS * 60 * 60 * 1000);
    const memberIds: string[] = [];
    const anonymizedMemberIds: string[] = [];
    const retentionDeletedMemberIds: string[] = [];
    const retentionDeletedRegistrationIds: string[] = [];
    const anonymizedRegistrationIds: string[] = [];
    const anonymizedOrderIds: string[] = [];
    const retentionDeletedDocumentIds: string[] = [];
    const retentionDeletedEmailIds: string[] = [];
    const retentionDeletedUserIds: string[] = [];
    const retentionDeletedPaymentGroup: PaymentGroupIds = { invoiceIds: [], paymentIds: [], balanceItemIds: [] };

    for (const entry of await DeletionLogService.getAll()) {
        if (entry.deletedAt < keepAfter) {
            if (!options.dryRun) {
                await DeletionLogService.remove(entry);
            }
            continue;
        }

        if (isWrittenByDataRetention(entry.type) && entry.deletedAt > replayBefore) {
            continue;
        }

        if (entry.type === 'member') {
            memberIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-member') {
            retentionDeletedMemberIds.push(entry.id);
            continue;
        }

        if (entry.type === 'anonymized-member') {
            anonymizedMemberIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-registration') {
            retentionDeletedRegistrationIds.push(entry.id);
            continue;
        }

        if (entry.type === 'anonymized-registration') {
            anonymizedRegistrationIds.push(entry.id);
            continue;
        }

        if (entry.type === 'anonymized-order') {
            anonymizedOrderIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-document') {
            retentionDeletedDocumentIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-email') {
            retentionDeletedEmailIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-user') {
            retentionDeletedUserIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-invoice') {
            retentionDeletedPaymentGroup.invoiceIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-payment') {
            retentionDeletedPaymentGroup.paymentIds.push(entry.id);
            continue;
        }

        if (entry.type === 'retention-deleted-balance-item') {
            retentionDeletedPaymentGroup.balanceItemIds.push(entry.id);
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

    for (let i = 0; i < memberIds.length; i += 500) {
        const restored = await Member.select('id')
            .where('id', memberIds.slice(i, i + 500))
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

    for (let i = 0; i < retentionDeletedMemberIds.length; i += 500) {
        const restored = await Member.select('id')
            .where('id', retentionDeletedMemberIds.slice(i, i + 500))
            .fetch();

        for (const { id } of restored) {
            if (options.dryRun) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: '[Dry run] Would delete restored member again (data retention)',
                });
                continue;
            }

            try {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Deleting restored member again (data retention)',
                });
                await DataRetentionMemberDeleter.delete(id);
            } catch (e) {
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to delete restored member (data retention)',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }

    for (let i = 0; i < anonymizedMemberIds.length; i += 500) {
        const restored = await Member.select('id')
            .where('id', anonymizedMemberIds.slice(i, i + 500))
            .where('anonymizedAt', null)
            .fetch();

        for (const { id } of restored) {
            if (options.dryRun) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: '[Dry run] Would anonymize restored member again',
                });
                continue;
            }

            try {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Anonymizing restored member again',
                });
                await DataRetentionMemberAnonymizer.anonymize(id);
            } catch (e) {
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to anonymize restored member',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }

    for (let i = 0; i < retentionDeletedRegistrationIds.length; i += 500) {
        const restored = await Registration.select('id')
            .where('id', retentionDeletedRegistrationIds.slice(i, i + 500))
            .fetch();

        for (const { id } of restored) {
            await replay(options, 'delete restored registration again (data retention)', () =>
                DataRetentionRegistrationDeleter.delete(id),
            );
        }
    }

    // After the members: a restored member that is anonymized again already moves its registrations
    for (let i = 0; i < anonymizedRegistrationIds.length; i += 500) {
        const restored = await Registration.select('id', 'memberId')
            .where('id', anonymizedRegistrationIds.slice(i, i + 500))
            .fetch();
        const activeMemberIds = new Set(
            restored.length
                ? (
                      await Member.select('id')
                          .where('id', [...new Set(restored.map((r) => r.memberId))])
                          .where('anonymizedAt', null)
                          .fetch()
                  ).map((m) => m.id)
                : [],
        );

        for (const { id, memberId } of restored) {
            if (!activeMemberIds.has(memberId)) {
                continue;
            }
            await replay(options, 'move restored registration to an anonymized member again', () =>
                DataRetentionRegistrationAnonymizer.anonymize(id),
            );
        }
    }

    for (let i = 0; i < anonymizedOrderIds.length; i += 500) {
        const restored = await Order.select('id')
            .where('id', anonymizedOrderIds.slice(i, i + 500))
            .where('anonymizedAt', null)
            .fetch();

        for (const { id } of restored) {
            await replay(options, 'anonymize restored order again', () =>
                DataRetentionOrderAnonymizer.anonymize(id),
            );
        }
    }

    for (let i = 0; i < retentionDeletedDocumentIds.length; i += 500) {
        const restored = await Document.select('id')
            .where('id', retentionDeletedDocumentIds.slice(i, i + 500))
            .fetch();
        for (const { id } of restored) {
            await replay(options, 'delete restored document again (data retention)', () =>
                DataRetentionDocumentPlanner.delete(id),
            );
        }
    }

    for (let i = 0; i < retentionDeletedEmailIds.length; i += 500) {
        const restored = await Email.select('id')
            .where('id', retentionDeletedEmailIds.slice(i, i + 500))
            .fetch();
        for (const { id } of restored) {
            await replay(options, 'delete restored email again (data retention)', () =>
                DataRetentionEmailPlanner.delete(id),
            );
        }
    }

    for (let i = 0; i < retentionDeletedUserIds.length; i += 500) {
        const restored = await User.select('id')
            .where('id', retentionDeletedUserIds.slice(i, i + 500))
            .fetch();
        for (const { id } of restored) {
            await replay(options, 'delete restored account again (data retention)', () =>
                DataRetentionAccountPlanner.delete(id),
            );
        }
    }

    await replayPaymentGroups(options, retentionDeletedPaymentGroup);
}

/**
 * The log only has the parts, so the restored parts are grouped again by their links. Each group is deleted
 * separately: a group that fails does not keep the others, and a restore of a month does not become one transaction.
 * The parts of a group are deleted together, so a restored invoice is deleted before its balance items.
 */
async function replayPaymentGroups(
    options: { dryRun?: boolean },
    ids: PaymentGroupIds,
) {
    const restored: PaymentGroupIds = { invoiceIds: [], paymentIds: [], balanceItemIds: [] };
    for (let i = 0; i < ids.invoiceIds.length; i += 500) {
        const rows = await Invoice.select('id').where('id', ids.invoiceIds.slice(i, i + 500)).fetch();
        restored.invoiceIds.push(...rows.map((row) => row.id));
    }
    for (let i = 0; i < ids.paymentIds.length; i += 500) {
        const rows = await Payment.select('id').where('id', ids.paymentIds.slice(i, i + 500)).fetch();
        restored.paymentIds.push(...rows.map((row) => row.id));
    }
    for (let i = 0; i < ids.balanceItemIds.length; i += 500) {
        const rows = await BalanceItem.select('id').where('id', ids.balanceItemIds.slice(i, i + 500)).fetch();
        restored.balanceItemIds.push(...rows.map((row) => row.id));
    }
    if (restored.invoiceIds.length + restored.paymentIds.length + restored.balanceItemIds.length === 0) {
        return;
    }

    const restoredIds = new Set([...restored.invoiceIds, ...restored.paymentIds, ...restored.balanceItemIds]);
    const grouped = new Set<string>();
    const onlyRestored = (parts: { id: string }[]) => parts.map((part) => part.id).filter((id) => restoredIds.has(id));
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
            DataRetentionPaymentDeleter.delete(parts),
        );
    }

    const rest: PaymentGroupIds = {
        invoiceIds: restored.invoiceIds.filter((id) => !grouped.has(id)),
        paymentIds: restored.paymentIds.filter((id) => !grouped.has(id)),
        balanceItemIds: restored.balanceItemIds.filter((id) => !grouped.has(id)),
    };
    if (rest.invoiceIds.length + rest.paymentIds.length + rest.balanceItemIds.length > 0) {
        await replay(options, 'delete restored payments, balance items and invoices again (data retention)', () =>
            DataRetentionPaymentDeleter.delete(rest),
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
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Failed to ' + action,
            attributes: { errorType: errorDiagnostics(e).errorType },
        });
    }
}
