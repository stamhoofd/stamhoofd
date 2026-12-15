import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import {
    BalanceItem,
    Member,
    MemberPlatformMembership,
    Platform,
    RegistrationPeriod,
} from '@stamhoofd/models';
import { SQL, SQLOrderBy, SQLWhereSign } from '@stamhoofd/node-sql';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemType,
    TranslatedString,
} from '@stamhoofd/structures';
import { Formatter, sleep } from '@stamhoofd/utility';
import { PlatformMembershipService } from '../services/PlatformMembershipService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export const MembershipCharger = {
    async charge() {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Charging memberships' });

        const platform = await Platform.getShared();
        const chargeVia = platform.membershipOrganizationId;
        const nextPeriodId = platform.nextPeriodId;

        if (!chargeVia) {
            throw new SimpleError({
                code: 'missing_membership_organization',
                message: 'Missing membershipOrganizationId',
                human: $t('%Ft'),
            });
        }

        function getType(id: string) {
            return platform.config.membershipTypes.find((t) => t.id === id);
        }

        // Cache the registration period relation per periodId, so we only load each period once.
        const periodRelationCache = new Map<string, BalanceItemRelation | null>();
        async function getPeriodRelation(periodId: string): Promise<BalanceItemRelation | null> {
            if (periodRelationCache.has(periodId)) {
                return periodRelationCache.get(periodId)!;
            }

            const period = await RegistrationPeriod.getByID(periodId);
            const relation = period
                ? BalanceItemRelation.create({
                      id: period.id,
                      name: new TranslatedString(period.getBaseStructure().name),
                  })
                : null;

            periodRelationCache.set(periodId, relation);
            return relation;
        }

        let createdCount = 0;
        let createdPrice = 0;
        let q = MemberPlatformMembership.select()
            .where('deletedAt', null)
            .where('locked', false)
            .where(
                SQL.where('trialUntil', null).or('trialUntil', SQLWhereSign.LessEqual, new Date()),
            );

        if (nextPeriodId) {
            q = q.where('periodId', '!=', nextPeriodId);
        }

        // allBatched() paginates by id ASC internally, so we must not set a custom order by here.
        for await (const memberships of q.limit(100).allBatched()) {
            const memberIds = Formatter.uniqueArray(memberships.map((m) => m.memberId));
            const members = await Member.getByIDs(...memberIds);
            const createdBalanceItems: BalanceItem[] = [];

            for (const membership of memberships) {
                // charge
                if (membership.balanceItemId) {
                    if (!membership.locked) {
                        // Lock this membership
                        membership.locked = true;
                        await membership.save();
                    }
                    continue;
                }

                const type = getType(membership.membershipTypeId);
                if (!type) {
                    void reportException(
                        'backend.membership.unknown_type',
                        new Error('Membership type missing for charge'),
                    );
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Unknown membership type id',
                    });
                    continue;
                }

                const member = members.find((m) => m.id === membership.memberId);

                if (!member) {
                    void reportException(
                        'backend.membership.missing_member',
                        new Error('Member missing while processing membership'),
                    );
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Unexpected missing member id',
                    });
                    continue;
                }

                // Force price update (required because could have changed - especially for free memberships in combination with deletes)
                try {
                    await PlatformMembershipService.calculatePrice(membership, member);
                } catch (e) {
                    void reportException('backend.membership.calculate_charge_price', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to update price for membership. Not charged',
                    });
                    continue;
                }

                // Lock membership
                membership.locked = true;

                if (membership.organizationId === chargeVia) {
                    // Do not charge
                    await membership.save();
                    continue;
                }

                const balanceItem = new BalanceItem();
                balanceItem.unitPrice = membership.price;
                balanceItem.amount = 1;
                balanceItem.name =
                    Formatter.dateNumber(membership.startDate, true) +
                    ' ' +
                    $t('%10C') +
                    ' ' +
                    Formatter.dateNumber(membership.expireDate ?? membership.endDate, true);
                balanceItem.relations = new Map([
                    [
                        BalanceItemRelationType.Member,
                        BalanceItemRelation.create({
                            id: member.id,
                            name: new TranslatedString(member.details.name),
                        }),
                    ],
                    [
                        BalanceItemRelationType.MembershipType,
                        BalanceItemRelation.create({
                            id: type.id,
                            name: new TranslatedString(type.name),
                        }),
                    ],
                ]);

                // Add the registration period (working year) relation so it is visible in the item description.
                const periodRelation = await getPeriodRelation(membership.periodId);
                if (periodRelation) {
                    balanceItem.relations.set(
                        BalanceItemRelationType.RegistrationPeriod,
                        periodRelation,
                    );
                }

                balanceItem.type = BalanceItemType.PlatformMembership;
                balanceItem.organizationId = chargeVia;
                balanceItem.payingOrganizationId = membership.organizationId;

                await balanceItem.save();
                membership.balanceItemId = balanceItem.id;
                membership.maximumFreeAmount = membership.freeAmount;
                await membership.save();

                createdBalanceItems.push(balanceItem);

                createdCount += 1;
                createdPrice += membership.price;
            }
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Charged memberships' });
    },

    async updatePrices(organizationId?: string) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Update prices' });

        // Loop all
        let lastId = '';
        let createdCount = 0;
        const chunkSize = 100;

        while (true) {
            await sleep(200);
            const q = MemberPlatformMembership.select()
                .where('id', SQLWhereSign.Greater, lastId)
                .where('balanceItemId', null)
                .where('deletedAt', null)
                .where('locked', false);

            if (organizationId) {
                q.where('organizationId', organizationId);
            }

            const memberships = await q
                .limit(chunkSize)
                .orderBy(
                    new SQLOrderBy({
                        column: SQL.column('id'),
                        direction: 'ASC',
                    }),
                )
                .fetch();

            if (memberships.length === 0) {
                break;
            }

            const memberIds = Formatter.uniqueArray(memberships.map((m) => m.memberId));
            const members = await Member.getByIDs(...memberIds);

            for (const membership of memberships) {
                const member = members.find((m) => m.id === membership.memberId);

                if (!member) {
                    void reportException(
                        'backend.membership.missing_member',
                        new Error('Member missing while processing membership'),
                    );
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Unexpected missing member id',
                    });
                    continue;
                }

                // Force price update (required because could have changed - especially for free memberships in combination with deletes)
                try {
                    await PlatformMembershipService.calculatePrice(membership, member);
                    await membership.save();
                } catch (e) {
                    void reportException('backend.membership.refresh_price', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to update price for membership',
                    });
                    continue;
                }
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Updated price for membership',
                });
                createdCount += 1;
            }

            if (memberships.length < chunkSize) {
                break;
            }

            const z = lastId;
            lastId = memberships[memberships.length - 1].id;

            if (lastId === z) {
                throw new Error('Unexpected infinite loop found in MembershipCharger');
            }
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Updated prices of memberships' });
    },
};
