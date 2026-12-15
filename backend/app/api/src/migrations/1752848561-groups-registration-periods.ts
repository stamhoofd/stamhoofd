import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import {
    Group,
    Organization,
    OrganizationRegistrationPeriod,
    Registration,
    RegistrationInvitation,
    RegistrationPeriod,
    V1GroupMigrationData,
    V1WaitingListMigrationData,
} from '@stamhoofd/models';
import type { CycleInformation } from '@stamhoofd/structures';
import {
    GroupCategory,
    GroupCategorySettings,
    GroupPrivateSettings,
    GroupSettings,
    GroupStatus,
    GroupType,
    RegistrationPeriodSettings,
    TranslatedString,
} from '@stamhoofd/structures';
import { LoggingTools } from '@stamhoofd/utility';
import { SeedTools } from '../helpers/SeedTools.js';
import { GroupService } from '../services/GroupService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    if (STAMHOOFD.platformName.toLowerCase() !== 'stamhoofd') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped for this deployment' });
        return;
    }

    const dryRun = false;
    await start(dryRun);

    if (dryRun) {
        throw new Error('Migration did not finish because of dryRun');
    }
});

const cycleIfMigrated = -99;

async function start(dryRun: boolean) {
    const batchProcessor = SeedTools.createBatchProcessor({
        batchSize: 50,
        action: async (organization: Organization) => {
            const groups: Group[] = await Group.select()
                .where('organizationId', organization.id)
                .fetch();

            if (groups.length === 0) {
                await createDefaultRegistrationPeriod(organization, dryRun);
                return;
            }

            if (groups.some((g) => g.cycle === cycleIfMigrated)) {
                return;
            }

            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Migrating organization registration periods',
            });

            // sort groups by start date
            groups.sort((a, b) => a.settings.startDate.getTime() - b.settings.startDate.getTime());

            const activeGroups = groups.filter(
                (g) => g.status !== GroupStatus.Archived && g.deletedAt === null,
            );
            const bestCurrentPeriodSpan = await calculateBestCurrentPeriodSpan(activeGroups);

            const allGroups: Group[] = await migrateGroups(
                { groups, organization, periodSpan: bestCurrentPeriodSpan },
                dryRun,
            );

            // cleanup
            for (const group of allGroups) {
                await cleanupGroup(group, dryRun);
            }
        },
    });

    const progressLogger = await LoggingTools.createProgressLoggerFromQuery(Organization.select());
    batchProcessor.setProgressLogger(progressLogger);

    for await (const organization of Organization.select().all()) {
        await batchProcessor.execute(organization);
    }

    await batchProcessor.finish();
}

async function cleanupGroup(group: Group, dryRun: boolean) {
    group.settings.cycleSettings = new Map();
    group.settings.preventPreviousGroupIds = [];
    group.settings.requirePreviousGroupIds = [];
    group.cycle = cycleIfMigrated;
    if (group.status === GroupStatus.Archived) {
        group.status = GroupStatus.Closed;
    }

    if (!dryRun) {
        await GroupService.refreshOccupancy(group);
        await group.save();
    }
}

async function migrateGroups(
    {
        groups,
        organization,
        periodSpan,
    }: {
        groups: Group[];
        organization: Organization;
        periodSpan: { startDate: Date; endDate: Date };
    },
    dryRun: boolean,
) {
    // #region create periods
    const previousYearStartDate = new Date(periodSpan.startDate);
    previousYearStartDate.setFullYear(previousYearStartDate.getFullYear() - 1);

    const archivePeriod = await createRegistrationPeriod(
        {
            // todo: what should be the start date?
            startDate: previousYearStartDate,
            endDate: new Date(periodSpan.startDate.getTime() - 1),
            // Don't lock the archive period: locking requires an extra manual step
            // after the migration to make archived work years editable again.
            locked: false,
            organization,
            previousPeriodId: undefined,
            customName: 'Gearchiveerde periodes',
        },
        dryRun,
    );

    const archiveOrganizationPeriod = await createOrganizationRegistrationPeriod(
        {
            organization,
            period: archivePeriod,
        },
        dryRun,
    );

    const currentPeriod = await createRegistrationPeriod(
        {
            startDate: periodSpan.startDate,
            endDate: periodSpan.endDate,
            locked: false,
            previousPeriodId: archivePeriod.id,
            organization,
        },
        dryRun,
    );

    organization.periodId = currentPeriod.id;

    if (!dryRun) {
        await organization.save();
    }

    const currentOrganizationRegistrationPeriod = await createOrganizationRegistrationPeriod(
        {
            organization,
            period: currentPeriod,
        },
        dryRun,
    );
    // #endregion

    // (to add to categories later)
    const groupMap = new Map<
        // original group id
        string,
        // groups in previous cycles
        Group[]
    >();

    for (const originalGroup of groups) {
        // archived groups should be migrated to the archive period
        const currentGroupPeriod =
            originalGroup.status === GroupStatus.Archived ? archivePeriod : currentPeriod;
        const currentCycle = originalGroup.cycle;
        const originalGroupId: string = originalGroup.id;
        originalGroup.periodId = currentGroupPeriod.id;
        originalGroup.settings.hasCustomDates = checkShouldSetCustomDates(
            originalGroup,
            currentGroupPeriod,
        );

        // first migrate registrations for the current cycle
        await migrateRegistrations(
            {
                organization,
                period: currentGroupPeriod,
                originalGroup,
                newGroup: originalGroup,
                cycle: currentCycle,
            },
            dryRun,
        );

        // create migration data for current cycle
        const migrationData = new V1GroupMigrationData();
        // new and old id are the same for the current cycle
        migrationData.oldGroupId = originalGroup.id;
        migrationData.newGroupId = originalGroup.id;
        migrationData.oldCycle = currentCycle;
        if (!dryRun) {
            await migrationData.save();
        }

        const cycleSettingEntries = [...originalGroup.settings.cycleSettings.entries()].filter(
            ([cycle]) => {
                return cycle !== currentCycle;
            },
        );

        // most recent cycle first (highest cycle number)
        cycleSettingEntries.sort((a, b) => b[0] - a[0]);

        // create groups for the previous cycles and migrate registrations
        for (
            let previousPeriodIndex = 0;
            previousPeriodIndex < cycleSettingEntries.length;
            previousPeriodIndex++
        ) {
            const [cycle, cycleInformation] = cycleSettingEntries[previousPeriodIndex];
            const newGroup = createPreviousGroup({
                originalGroup,
                period: archivePeriod,
                cycleInformation,
                index: previousPeriodIndex,
            });

            const migrationData = new V1GroupMigrationData();
            migrationData.oldGroupId = originalGroup.id;
            migrationData.oldCycle = cycle;

            const registrationCount = await Registration.select()
                .where('groupId', originalGroup.id)
                .andWhere('cycle', cycle)
                .count();

            // only create group if there are registrations
            if (registrationCount > 0) {
                if (!dryRun) {
                    await newGroup.save();
                    migrationData.newGroupId = newGroup.id;
                    await migrationData.save();
                }

                await migrateRegistrations(
                    { organization, period: archivePeriod, originalGroup, newGroup, cycle },
                    dryRun,
                );

                const allPreviousGroups = groupMap.get(originalGroupId);
                if (allPreviousGroups) {
                    allPreviousGroups.push(newGroup);
                } else {
                    groupMap.set(originalGroupId, [newGroup]);
                }
            }
        }
    }

    // migrate require and prevent group ids
    for (const originalGroup of groups) {
        // migrate requirePreviousGroupIds
        const requirePreviousGroupIds = originalGroup.settings.requirePreviousGroupIds;
        const requireIdSet = new Set<string>();

        for (const groupIdToGetPreviousGroupOf of requirePreviousGroupIds) {
            const previousGroups = groupMap.get(groupIdToGetPreviousGroupOf);
            if (previousGroups && previousGroups.length > 0) {
                // previous groups are already ordered
                const firstPreviousGroup = previousGroups[0];
                requireIdSet.add(firstPreviousGroup.id);
            }
        }

        originalGroup.settings.requireGroupIds = [...requireIdSet];

        // migrate preventPreviousGroupIds
        const preventPreviousGroupIds = originalGroup.settings.preventPreviousGroupIds;
        const preventIdSet = new Set<string>();

        for (const groupIdToGetPreviousGroupOf of preventPreviousGroupIds) {
            const previousGroups = groupMap.get(groupIdToGetPreviousGroupOf);
            if (previousGroups && previousGroups.length > 0) {
                // previous groups are already ordered
                const firstPreviousGroup = previousGroups[0];
                preventIdSet.add(firstPreviousGroup.id);
            }
        }

        originalGroup.settings.preventGroupIds = [...preventIdSet];
    }

    // #region create categories for current period
    const nonArchivedGroupIds = [
        ...new Set(groups.filter((g) => g.status !== GroupStatus.Archived).map((g) => g.id)),
    ];
    const newCategoriesData = organization.meta.categories.map((c: GroupCategory) => {
        const category = GroupCategory.create({
            settings: GroupCategorySettings.create({
                ...c.settings,
            }),
            groupIds: [...new Set(c.groupIds.filter((id) => nonArchivedGroupIds.includes(id)))],
        });
        return {
            category,
            originalCategory: c,
        };
    });

    newCategoriesData.forEach((c) => {
        const newCategoryIds = [
            ...new Set(
                c.originalCategory.categoryIds.flatMap((id) => {
                    const result = newCategoriesData.find((c) => c.originalCategory.id === id);
                    if (result) {
                        return [result.category.id];
                    }
                    return [];
                }),
            ),
        ];
        c.category.categoryIds = newCategoryIds;
    });

    const originalRootCategoryId = organization.meta.rootCategoryId;
    const rootCategoryData = newCategoriesData.find(
        (c) => c.originalCategory.id === originalRootCategoryId,
    );
    if (!rootCategoryData) {
        throw new Error('No root category found');
    }

    currentOrganizationRegistrationPeriod.settings.rootCategoryId = rootCategoryData.category.id;

    const currentPeriodCategories = newCategoriesData.map((c) => c.category);
    currentOrganizationRegistrationPeriod.settings.categories = currentPeriodCategories;

    if (currentOrganizationRegistrationPeriod.settings.categories.length === 0) {
        throw new Error('No categories found');
    }

    if (!dryRun) {
        await currentOrganizationRegistrationPeriod.save();
    }
    // #endregion

    // #region archived category
    const archivedGroupIds = [
        ...new Set(groups.filter((g) => g.status === GroupStatus.Archived).map((g) => g.id)),
    ];
    const hasArchivedGroups = archivedGroupIds.length > 0;

    const archiveSubCategories = archivedGroupIds.map((originalGroupId) => {
        const originalGroup = groups.find((g) => g.id === originalGroupId)!;
        const childGroups = groupMap.get(originalGroupId) ?? [];
        const groupIds = [originalGroup, ...childGroups].map((g) => g.id);

        return GroupCategory.create({
            settings: GroupCategorySettings.create({
                name: originalGroup!.settings.name.toString(),
                public: false,
                maximumRegistrations: null,
            }),
            groupIds,
        });
    });

    const archiveCategory = GroupCategory.create({
        settings: GroupCategorySettings.create({
            name: 'Archief',
            description: 'Gearchiveerde groepen',
            public: false,
        }),
        categoryIds: archiveSubCategories.map((c) => c.id),
    });
    // #endregion

    // #region create categories for previous periods
    const allPreviousPeriodCategoriesData: {
        category: GroupCategory;
        originalCategory: GroupCategory | null;
    }[] = currentPeriodCategories.flatMap((originalCategory: GroupCategory) => {
        // important: do not set category ids on cloned category yet (because the new category ids are unknown still)
        const clonedCategory = GroupCategory.create({
            settings: GroupCategorySettings.create({
                ...originalCategory.settings,
            }),
        });

        if (originalCategory.groupIds.length) {
            // create category for each original group
            const newCategories = originalCategory.groupIds.flatMap((originalGroupId: string) => {
                const childGroups = groupMap.get(originalGroupId);

                // if(originalCategory)
                if (childGroups && childGroups.length) {
                    const originalGroup = groups.find((g) => g.id === originalGroupId)!;
                    const groupIds = childGroups.map((g) => g.id);
                    const newCategory = GroupCategory.create({
                        settings: GroupCategorySettings.create({
                            name: originalGroup.settings.name.toString(),
                            public: false,
                            maximumRegistrations: null,
                        }),
                        groupIds,
                    });

                    return [newCategory];
                }

                return [];
            });

            clonedCategory.groupIds = [];
            // set category ids because the ids are correct
            clonedCategory.categoryIds = newCategories.map((c) => c.id);

            return [
                { category: clonedCategory, originalCategory },
                ...newCategories.map((c) => ({ category: c, originalCategory: null })),
            ];
        }

        // important: do not set category ids on cloned category yet (because the new category ids are unknown still)
        return [{ category: clonedCategory, originalCategory }];
    });

    // update the category ids
    const allPreviousPeriodCategories = allPreviousPeriodCategoriesData.map((c) => {
        if (!c.originalCategory) {
            return c.category;
        }

        const category = c.category;

        // update category ids, if the category ids are not empty this means the ids are correct already
        if (category.categoryIds.length === 0) {
            category.categoryIds = c.originalCategory.categoryIds.flatMap((originalCategoryId) => {
                const newCategoryData = allPreviousPeriodCategoriesData.find(
                    (c) => c.originalCategory && c.originalCategory.id === originalCategoryId,
                );
                if (newCategoryData) {
                    return [newCategoryData.category.id];
                }
                return [];
            });
        }

        return category;
    });

    const previousRootCategoryId = currentOrganizationRegistrationPeriod.settings.rootCategoryId;
    const previousRootCategoryData = allPreviousPeriodCategoriesData.find(
        (c) => c.originalCategory && c.originalCategory.id === previousRootCategoryId,
    );
    if (!previousRootCategoryData) {
        throw new Error(`No root category found for archive period (${previousRootCategoryId})`);
    }

    // add archive category to root category
    if (hasArchivedGroups) {
        previousRootCategoryData.category.categoryIds.push(archiveCategory.id);
    }

    archiveOrganizationPeriod.settings.rootCategoryId = previousRootCategoryData.category.id;
    archiveOrganizationPeriod.settings.categories = hasArchivedGroups
        ? [...allPreviousPeriodCategories, archiveCategory, ...archiveSubCategories]
        : allPreviousPeriodCategories;

    if (archiveOrganizationPeriod.settings.categories.length === 0) {
        throw new Error('No categories found for archive period');
    }

    if (!dryRun) {
        await archiveOrganizationPeriod.save();
    }
    // #endregion

    const result: Group[] = [...groups, ...[...groupMap.values()].flat()];
    return result;
}

export function checkShouldSetCustomDates(group: Group, period: RegistrationPeriod): boolean {
    // if difference between period start and group start, or between period and group end is bigger than 1 month
    return (
        isDifferenceBiggerThanMonth(period.startDate, group.settings.startDate) ||
        isDifferenceBiggerThanMonth(period.endDate, group.settings.endDate)
    );
}

/**
 * True if difference larger than 30 days.
 * @param date1
 * @param date2
 */
function isDifferenceBiggerThanMonth(date1: Date, date2: Date): boolean {
    const diffMs = Math.abs(date1.getTime() - date2.getTime());
    const msPerDay = 24 * 60 * 60 * 1000;
    const diffDays = diffMs / msPerDay;

    return diffDays > 30;
}

async function migrateRegistrations(
    {
        organization,
        period,
        originalGroup,
        newGroup,
        cycle,
    }: {
        organization: Organization;
        period: RegistrationPeriod;
        originalGroup: Group;
        newGroup: Group;
        cycle: number;
    },
    dryRun: boolean,
) {
    // what for waiting lists of archive groups (previous cycles)?
    let waitingList: Group | null = null;

    const getOrCreateWaitingList = async () => {
        if (newGroup.waitingListId) {
            if (waitingList !== null) {
                return waitingList;
            }
            const fetchedWaitingList = await Group.getByID(newGroup.waitingListId);

            if (!fetchedWaitingList) {
                throw new Error(
                    `Waiting list not found: (waitingListId: ${newGroup.waitingListId}, groupId: ${newGroup.id})`,
                );
            }
        }

        const newWaitingList = new Group();
        newWaitingList.cycle = cycleIfMigrated;
        newWaitingList.type = GroupType.WaitingList;
        newWaitingList.organizationId = organization.id;
        newWaitingList.periodId = period.id;
        newWaitingList.settings = GroupSettings.create({
            name: TranslatedString.create($t('%yh') + ' ' + newGroup.settings.name.toString()),
            period: period.getBaseStructure(),
        });

        const migrationData = new V1WaitingListMigrationData();
        migrationData.oldGroupId = originalGroup.id;
        migrationData.oldCycle = cycle;

        if (!dryRun) {
            await newWaitingList.save();
            migrationData.newGroupId = newWaitingList.id;
            await migrationData.save();
        }

        waitingList = newWaitingList;
        return newWaitingList;
    };

    const registrations = await Registration.select()
        .where('groupId', originalGroup.id)
        .andWhere('cycle', cycle)
        .fetch();

    for (const registration of registrations) {
        let invitation: RegistrationInvitation | null = null;

        if (registration.waitingList) {
            const waitingList = await getOrCreateWaitingList();
            if (newGroup.waitingListId !== waitingList.id) {
                newGroup.waitingListId = waitingList.id;

                if (!dryRun) {
                    await newGroup.save();
                }
            }

            registration.groupId = waitingList.id;

            // in V1 registeredAt is not set on waiting list registrations
            registration.registeredAt = registration.createdAt;

            if (registration.canRegister) {
                // we should create an invitation
                invitation = new RegistrationInvitation();
                invitation.groupId = newGroup.id;
                invitation.memberId = registration.memberId;
                invitation.organizationId = organization.id;
                invitation.createdAt = registration.createdAt;

                // deprecated -> set to false
                registration.canRegister = false;
            }
        } else {
            registration.groupId = newGroup.id;
        }

        registration.periodId = period.id;
        registration.cycle = cycle;

        if (!dryRun) {
            await registration.save();
            if (invitation) {
                try {
                    await invitation.save();
                } catch (e) {
                    // do not throw if duplicate
                    if (e.code !== 'ER_DUP_ENTRY') {
                        throw e;
                    }
                }
            }
        }
    }
}

// #region period spans
type PeriodSpan = {
    startMonth: number;
    span: number;
};

function getPeriodSpans() {
    const results: PeriodSpan[] = [];
    const monthSpans: number[] = [12];

    for (const monthSpan of monthSpans) {
        for (let i = 0; i < monthSpan; i++) {
            results.push({ startMonth: i, span: monthSpan });
        }
    }

    return results;
}

const periodSpans = getPeriodSpans();

const defaultYear = 2025;
const defaultPeriodSpan = periodSpans.find(
    (periodSpan) => periodSpan.span === 12 && periodSpan.startMonth === 8,
)!;

function findBestPeriodMatch(cyclePeriod: { startDate: Date; endDate: Date }): {
    year: number;
    periodSpan: PeriodSpan;
} {
    // best match = most days overlap and least days missing
    const startYear = cyclePeriod.startDate.getFullYear();
    const endYear = cyclePeriod.endDate.getFullYear();

    const yearsToLoop = new Set([startYear - 1, startYear, endYear, endYear + 1]);
    const cycleInfo = {
        startDate: cyclePeriod.startDate,
        endDate: cyclePeriod.endDate,
    };

    let bestMatch: {
        year: number;
        periodSpan: PeriodSpan;
        daysMissing: number;
        daysOverlapping: number;
    } | null = null;

    for (const periodSpan of periodSpans) {
        const repeat = 12 / periodSpan.span;

        for (let i = 0; i < repeat; i++) {
            const startMonth = i * periodSpan.span + periodSpan.startMonth;

            for (const year of yearsToLoop) {
                const { daysMissing, daysOverlapping } = getDaysMissingAndOverlap(cycleInfo, {
                    startDate: new Date(year, startMonth, 1),
                    endDate: new Date(
                        new Date(year, startMonth + periodSpan.span, 1).getTime() - 1,
                    ),
                });

                if (bestMatch === null) {
                    bestMatch = {
                        year,
                        periodSpan,
                        daysMissing,
                        daysOverlapping,
                    };
                    continue;
                }

                if (daysOverlapping < 0) {
                    continue;
                }

                if (daysOverlapping > bestMatch.daysOverlapping) {
                    bestMatch = {
                        year,
                        periodSpan,
                        daysMissing,
                        daysOverlapping,
                    };
                    continue;
                }

                if (
                    daysOverlapping === bestMatch.daysOverlapping &&
                    daysMissing < bestMatch.daysMissing
                ) {
                    bestMatch = {
                        year,
                        periodSpan,
                        daysMissing,
                        daysOverlapping,
                    };
                    continue;
                }
            }
        }
    }

    if (bestMatch) {
        return { year: bestMatch.year, periodSpan: bestMatch.periodSpan };
    }

    return { year: defaultYear, periodSpan: periodSpans[0] };
}

/**
 * returns the number of days that the periods overlap and the number of days that are missing from the longest period
 * @param period
 * @param targetPeriod
 */
export function getDaysMissingAndOverlap(
    period1: { startDate: Date; endDate: Date },
    period2: { startDate: Date; endDate: Date },
): { daysMissing: number; daysOverlapping: number; longestPeriodInDays: number } {
    const totalDays1 = differenceInDays(period1.startDate, period1.endDate);
    const totalDays2 = differenceInDays(period2.startDate, period2.endDate);

    const targetPeriod = totalDays1 > totalDays2 ? period1 : period2;
    const otherPeriod = totalDays1 > totalDays2 ? period2 : period1;

    const startOverlap =
        targetPeriod.startDate.getTime() > otherPeriod.startDate.getTime()
            ? targetPeriod.startDate
            : otherPeriod.startDate;
    const endOverlap =
        targetPeriod.endDate.getTime() < otherPeriod.endDate.getTime()
            ? targetPeriod.endDate
            : otherPeriod.endDate;

    const daysOverlapping =
        startOverlap.getTime() > endOverlap.getTime()
            ? 0
            : differenceInDays(startOverlap, endOverlap);

    const daysMissing =
        totalDays1 > totalDays2 ? totalDays1 - daysOverlapping : totalDays2 - daysOverlapping;

    return {
        daysMissing,
        daysOverlapping,
        longestPeriodInDays: totalDays1 > totalDays2 ? totalDays1 : totalDays2,
    };
}
// #endregion

async function calculateBestCurrentPeriodSpan(
    groups: Group[],
): Promise<{ startDate: Date; endDate: Date }> {
    // #region separate short and long groups
    const shortGroups: Group[] = [];
    const longGroups: Group[] = [];

    for (const group of groups) {
        const { startDate, endDate } = group.settings as { startDate: Date; endDate: Date };
        if (startDate && endDate && differenceInDays(startDate, endDate) < 150) {
            shortGroups.push(group);
        } else {
            longGroups.push(group);
        }
    }
    // #endregion

    // #region search the best period span
    const periodSpanCounts = new Map<PeriodSpan, { year: number; group: Group }[]>();
    let topPeriodSpan: PeriodSpan = defaultPeriodSpan;
    let topCount: number = 0;

    /**
     * Use the long groups to calculate the best period span.
     * If there are no long groups, use the short groups.
     * If there are no short groups, use the default period span.
     */
    for (const group of longGroups.length ? longGroups : shortGroups) {
        const { startDate, endDate } = group.settings as { startDate: Date; endDate: Date };

        // month start, month end, span
        const { periodSpan: bestPeriod, year } = findBestPeriodMatch({
            startDate,
            endDate,
        });

        const groups = periodSpanCounts.get(bestPeriod) ?? [];
        // also keep track of the year to find the best year later
        groups.push({ group, year });

        if (groups.length > topCount) {
            topCount = groups.length;
            topPeriodSpan = bestPeriod;
        }
        periodSpanCounts.set(bestPeriod, groups);
    }

    const topYear = calculateTopYear(topPeriodSpan, groups);
    return getTimeSpan(topYear, topPeriodSpan);
}

// #region helpers
function differenceInDays(date1: Date, date2: Date) {
    const diffTime = Math.abs(date2.getTime() - date1.getTime());
    return timeToDays(diffTime);
}

function timeToDays(time: number): number {
    return Math.ceil(time / (1000 * 60 * 60 * 24));
}

// #endregion

// #region factories
async function createDefaultRegistrationPeriod(organization: Organization, dryRun: boolean) {
    // first check if already has a registration period for the organization
    const registrationPeriod = await RegistrationPeriod.getByID(organization.periodId);
    if (registrationPeriod && registrationPeriod.organizationId === organization.id) {
        return;
    }

    // create new registration period, every organization should have a registration period with an organization id
    const period = await createRegistrationPeriod(
        {
            organization,
            startDate: new Date(2025, 0, 1, 0, 0, 0, 0),
            endDate: new Date(2025, 11, 31, 59, 59, 59, 999),
        },
        dryRun,
    );

    organization.periodId = period.id;

    if (!dryRun) {
        await organization.save();
    }
}

async function createOrganizationRegistrationPeriod(
    options: {
        organization: Organization;
        period: RegistrationPeriod;
    },
    dryRun: boolean,
) {
    const organizationRegistrationPeriod = new OrganizationRegistrationPeriod();

    organizationRegistrationPeriod.organizationId = options.organization.id;
    organizationRegistrationPeriod.periodId = options.period.id;

    if (!dryRun) {
        await organizationRegistrationPeriod.save();
    }

    return organizationRegistrationPeriod;
}

async function createRegistrationPeriod(
    options: {
        startDate?: Date;
        endDate?: Date;
        previousPeriodId?: string;
        locked?: boolean;
        organization?: Organization;
        customName?: string;
    },
    dryRun: boolean,
) {
    const period = new RegistrationPeriod();

    period.organizationId = options.organization ? options.organization.id : null;
    period.startDate = options.startDate ?? new Date(2024, 0, 1, 0, 0, 0, 0);
    period.endDate = options.endDate ?? new Date(2024, 11, 31, 59, 59, 59, 999);
    if (options.previousPeriodId) {
        period.previousPeriodId = options.previousPeriodId;
    }
    period.settings = RegistrationPeriodSettings.create({});
    period.locked = options.locked ?? false;

    if (options.customName) {
        period.customName = options.customName;
    }

    if (!dryRun) {
        await period.save();
    }

    return period;
}

function createPreviousGroup({
    originalGroup,
    period,
    cycleInformation,
    index,
}: {
    originalGroup: Group;
    period: RegistrationPeriod;
    cycleInformation: CycleInformation;
    index: number;
}) {
    const newGroup = new Group();
    newGroup.organizationId = originalGroup.organizationId;
    newGroup.periodId = period.id;
    newGroup.status = originalGroup.status;
    newGroup.createdAt = originalGroup.createdAt;
    newGroup.deletedAt = originalGroup.deletedAt;

    const originalPrivateSettings: GroupPrivateSettings = originalGroup.privateSettings;

    // todo: should group ids in permissions get updated?
    newGroup.privateSettings = GroupPrivateSettings.create({
        ...originalPrivateSettings,
    });

    newGroup.cycle = cycleIfMigrated;

    const originalSettings: GroupSettings = originalGroup.settings;

    const periodStartDate: Date = period.startDate;
    const periodEndDate: Date = period.endDate;

    // todo: how to choose start and end dates?
    let startDate = new Date(periodStartDate);
    let endDate = new Date(periodEndDate);

    if (cycleInformation.startDate && cycleInformation.endDate) {
        startDate = new Date(cycleInformation.startDate);
        endDate = new Date(cycleInformation.endDate);
    }

    const isPlural = index > 0;
    const extraName = isPlural ? `${index + 1} periodes geleden` : `${index + 1} periode geleden`;

    newGroup.settings = GroupSettings.create({
        ...originalSettings,
        cycleSettings: new Map(),
        name: new TranslatedString(`${originalSettings.name.toString()} (${extraName})`),
        startDate,
        endDate,
        hasCustomDates: true,
        period: period.getBaseStructure(),
    });
    newGroup.type = originalGroup.type;

    return newGroup;
}
// #endregion

function calculateTopYear(periodSpan: PeriodSpan, groups: Group[]): number {
    let topYear = periodSpan.startMonth > 6 ? 2025 : 2026;

    if (groups.length === 0) {
        return topYear;
    }

    const calculateTopYearHelper = (groups: Group[]): number => {
        // most recent groups first (in case of ties)
        const sortedGroups = [...groups].sort(
            (a, b) => b.settings.startDate.getTime() - a.settings.startDate.getTime(),
        );

        for (const group of sortedGroups) {
            const year = getBestGroupYear(periodSpan, group);
            if (year === null) {
                continue;
            }
            const count = yearCount.get(year) ?? 0;
            yearCount.set(year, count + 1);
        }

        let topYearCount = 0;

        for (const [year, count] of yearCount.entries()) {
            if (count > topYearCount) {
                topYearCount = count;
                topYear = year;
            }
        }

        return topYear;
    };

    const yearCount = new Map<number, number>();

    const areAllGroupsPossibleEvents: boolean = groups.every((group) =>
        isGroupShorterThanMonth(group),
    );

    if (areAllGroupsPossibleEvents) {
        return calculateTopYearHelper(groups);
    }

    const ifEventsExcluded = calculateTopYearHelper(
        groups.filter((g) => !isGroupShorterThanMonth(g)),
    );
    const ifEventsIncluded = calculateTopYearHelper(groups);
    const difference = Math.abs(ifEventsIncluded - ifEventsExcluded);

    // the difference should never be greater than 1
    if (difference > 1) {
        const max = Math.max(ifEventsIncluded, ifEventsExcluded);
        // year cannot be bigger than 2026
        if (max > 2026) {
            return Math.min(ifEventsIncluded, ifEventsExcluded, 2026);
        }
        return max;
    }

    // year cannot be bigger than 2026
    if (ifEventsExcluded > 2026 && ifEventsIncluded < 2026) {
        return ifEventsIncluded;
    }

    return Math.min(ifEventsExcluded, 2026);
}

function isGroupShorterThanMonth(group: Group) {
    const diffMs = group.settings.endDate.getTime() - group.settings.startDate.getTime();
    const msPerDay = 24 * 60 * 60 * 1000;
    const diffDays = diffMs / msPerDay;

    return diffDays < 30;
}

function getTimeSpan(year: number, periodSpan: PeriodSpan): { startDate: Date; endDate: Date } {
    const startDate = new Date(year, periodSpan.startMonth, 1);
    const endDate = new Date(new Date(year, periodSpan.startMonth + periodSpan.span).getTime() - 1);
    return { startDate, endDate };
}

function getBestGroupYear(periodSpan: PeriodSpan, group: Group): number | null {
    const startDate = group.settings.startDate;
    const endDate = group.settings.endDate;
    const groupTimeSpan = { startDate, endDate };

    // ignore groups longer than 2 years
    if (!isYearDifferenceLessThanTwo(startDate, endDate)) {
        return null;
    }

    const startYear = startDate.getFullYear();

    const possibleYears: number[] = [startYear + 1, startYear, startYear - 1];
    let topDaysOverlap = 0;
    let topYear = periodSpan.startMonth > 6 ? 2025 : 2026;

    for (const possibleYear of possibleYears) {
        const possibleTimeSpan = getTimeSpan(possibleYear, periodSpan);
        const result = getDaysMissingAndOverlap(possibleTimeSpan, groupTimeSpan);
        if (result.daysOverlapping > topDaysOverlap) {
            topDaysOverlap = result.daysOverlapping;
            topYear = possibleYear;
        }
    }

    return topYear;
}

/**
 * Checks if the difference in year between two dates is less than 2.
 * @param {Date} date1
 * @param {Date} date2
 * @returns {boolean}
 */
function isYearDifferenceLessThanTwo(date1: Date, date2: Date): boolean {
    const d1 = new Date(date1);
    const d2 = new Date(date2);

    // Get the base year difference
    const yearDiff = d2.getFullYear() - d1.getFullYear();

    // If the absolute difference is 0 or 1, it's definitely less than 2
    if (Math.abs(yearDiff) < 2) {
        return true;
    }

    // If the difference is exactly 2, we need to check the exact time elapsed.
    // Example: Jan 1, 2022 to Jan 1, 2024 is exactly 2 years (should be false).
    // Example: Jan 1, 2022 to Dec 31, 2023 is almost 2 years (true, handled above by diff=1 logic? No, 2023-2022=1).

    // Actually, let's re-evaluate:
    // If d1 = 2022-06-01, d2 = 2024-05-31 -> Year diff = 2. But actual time < 2 years.
    // If d1 = 2022-06-01, d2 = 2024-06-01 -> Year diff = 2. Actual time = 2 years (not less than).

    // The simplest way to check "less than 2 years" accurately including leap years and days:
    // Calculate the difference in milliseconds and compare against 2 years worth of ms.

    const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000; // Approximate average year length
    const LIMIT = 2 * MS_PER_YEAR;

    const diffTime = Math.abs(d2.getTime() - d1.getTime());

    return diffTime < LIMIT;
}
