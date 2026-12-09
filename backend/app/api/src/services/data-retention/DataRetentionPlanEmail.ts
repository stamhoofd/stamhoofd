import type { DataRetentionPlan } from '@stamhoofd/models';
import { Organization, Platform, User } from '@stamhoofd/models';
import type { DataRetentionPlanCount } from '@stamhoofd/structures';
import {
    appToUri,
    buildDataRetentionContext,
    DataRetentionAction,
    DataRetentionObjectType,
    EmailTemplateType,
    formatDataRetentionMonths,
    combineDataRetentionAuditLogCounts,
    getDataRetentionPlanCountName,
    getDataRetentionTermName,
    getOwnDataRetentionTerm,
    Replacement,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { sendEmailTemplate } from '../../helpers/EmailBuilder.js';
import { OrganizationAdminService } from '../OrganizationAdminService.js';
import { toLookup } from './DataRetentionTerms.js';

/**
 * A count is unusual when it is at least this many times the count of the previous plan, and at least MINIMUM_INCREASE higher.
 */
const INCREASE_FACTOR = 2;
const MINIMUM_INCREASE = 20;

/**
 * Tells the main administrators of a level what the plan will erase, with only counts: names stay in Stamhoofd.
 */
export class DataRetentionPlanEmail {
    static async send(plan: DataRetentionPlan, previous: DataRetentionPlan | null) {
        if (plan.counts.length === 0) {
            return;
        }

        const organization = plan.organizationId
            ? ((await Organization.getByID(plan.organizationId)) ?? null)
            : null;
        if (plan.organizationId && !organization) {
            return;
        }

        const platform = await Platform.getSharedStruct();
        const recipients = organization
            ? await OrganizationAdminService.getAdminRecipients(organization)
            : OrganizationAdminService.adminsToRecipients(
                  (await User.getPlatformAdmins({ verified: true })).filter(
                      (user) => !!user.permissions?.forPlatform(platform, user.email)?.hasFullAccess(),
                  ),
              );
        if (recipients.length === 0) {
            return;
        }

        const name = (row: DataRetentionPlanCount) => getRowName(row, plan.termNames);
        const warnings = getDataRetentionPlanWarnings(plan, previous);

        await sendEmailTemplate(organization, {
            template: { type: EmailTemplateType.DataRetentionPlanRecorded },
            recipients,
            type: 'transactional',
            fromStamhoofd: true,
            defaultReplacements: [
                Replacement.create({
                    token: 'organizationName',
                    value: organization?.name ?? STAMHOOFD.platformName,
                }),
                Replacement.create({
                    token: 'dataRetentionDate',
                    value: Formatter.date(plan.executeAt, true),
                }),
                Replacement.create({
                    token: 'dataRetentionWarnings',
                    html: warnings.length
                        ? '<p><strong>' +
                          Formatter.escapeHtml($t('Let op:')) +
                          '</strong></p><ul>' +
                          warnings.map((w) => '<li>' + Formatter.escapeHtml(w) + '</li>').join('') +
                          '</ul>'
                        : '',
                }),
                Replacement.create({
                    token: 'dataRetentionCounts',
                    html:
                        '<ul>' +
                        combineDataRetentionAuditLogCounts(plan.counts)
                            .map(
                                (row) =>
                                    '<li>' +
                                    Formatter.escapeHtml(name(row) + ': ' + row.count) +
                                    '</li>',
                            )
                            .join('') +
                        '</ul>',
                }),
                Replacement.create({
                    token: 'dataRetentionPlanUrl',
                    value: getDataRetentionPlanUrl(organization),
                }),
            ],
        });
    }
}

function getRowName(row: DataRetentionPlanCount, termNames: Map<string, string>) {
    return getDataRetentionPlanCountName(row, termNames.get(row.key ?? '') ?? row.key ?? '');
}

/**
 * What is unusual compared to the previous plan: a shorter term, a much higher count, and members that are deleted completely.
 */
export function getDataRetentionPlanWarnings(
    plan: Pick<DataRetentionPlan, 'counts' | 'terms' | 'termNames'>,
    previous: Pick<DataRetentionPlan, 'counts' | 'terms'> | null,
): string[] {
    const warnings: string[] = [];

    if (previous) {
        const before = toLookup(previous.terms);
        const after = toLookup(plan.terms);
        const keys = new Set(plan.counts.map((row) => row.key).filter((key) => key !== null));
        for (const key of keys) {
            const oldTerm = getOwnDataRetentionTerm(key, before);
            const newTerm = getOwnDataRetentionTerm(key, after);
            if (newTerm !== null && (oldTerm === null || newTerm < oldTerm)) {
                warnings.push(
                    $t('De termijn voor {name} werd verkort naar {term}.', {
                        name:
                            plan.termNames.get(key) ??
                            getDataRetentionTermName(
                                key,
                                buildDataRetentionContext({
                                    platformCategories: [],
                                    organizationCategories: [],
                                    groups: [],
                                }),
                            ),
                        term: formatDataRetentionMonths(newTerm),
                    }),
                );
            }
        }

        for (const row of plan.counts) {
            const previousCount =
                previous.counts.find(
                    (p) =>
                        p.objectType === row.objectType &&
                        p.action === row.action &&
                        p.key === row.key,
                )?.count ?? 0;
            if (
                row.count >= previousCount * INCREASE_FACTOR &&
                row.count - previousCount >= MINIMUM_INCREASE
            ) {
                warnings.push(
                    $t('{name}: {count}, tegenover {previous} in het vorige plan.', {
                        name: getRowName(row, plan.termNames),
                        count: row.count.toString(),
                        previous: previousCount.toString(),
                    }),
                );
            }
        }
    }

    const deleted = plan.counts.find(
        (row) =>
            row.objectType === DataRetentionObjectType.Member &&
            row.action === DataRetentionAction.Delete,
    );
    if (deleted) {
        warnings.push(
            $t('{count} leden worden volledig verwijderd, met hun inschrijvingen en documenten.', {
                count: deleted.count.toString(),
            }),
        );
    }

    return warnings;
}

/**
 * The plan screen: for the platform in the administration, for an organization in its dashboard.
 */
export function getDataRetentionPlanUrl(organization: Organization | null): string {
    const path = '/instellingen/privacy-en-gegevens/bewaartermijnen/plan';
    if (!organization) {
        return 'https://' + STAMHOOFD.domains.dashboard + '/' + appToUri('admin') + path;
    }
    return organization.getBaseStructure().dashboardUrl + path;
}
