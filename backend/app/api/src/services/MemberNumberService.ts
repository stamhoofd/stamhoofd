import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import type { MemberPlatformMembership } from '@stamhoofd/models';
import { Member, Organization, SequenceCounter } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { SQL, SQLCharLength, SQLWhereLike } from '@stamhoofd/node-sql';
import { MemberNumberAlgorithm } from '@stamhoofd/types/MemberNumberAlgorithm';

/** Assigns platform member numbers using the configured numbering algorithm. */
export class MemberNumberService {
    /**
     * Assign a missing number when automatic numbering is enabled.
     * Lock the member before allocating so concurrent memberships keep the first
     * assignment. The counter and member update commit or roll back together.
     * After commit, `member.details` reflects the details read or saved under the lock.
     */
    static async assignMemberNumber(member: Member, membership: MemberPlatformMembership) {
        if (member.details.memberNumber || !STAMHOOFD.MEMBER_NUMBER_ALGORITHM) {
            return;
        }

        try {
            member.details = await Database.instance.beginTransaction(async () => {
                const [locked] = await Member.getByIDsForUpdate(member.id);
                if (!locked) {
                    throw new Error(`Member with id ${member.id} not found`);
                }
                if (!locked.details.memberNumber) {
                    locked.details.memberNumber = await this.createMemberNumber(locked, membership);
                    await locked.save();
                }
                return locked.details;
            });
        } catch (error) {
            if (isSimpleError(error) || isSimpleErrors(error)) {
                throw error;
            }
            throw new SimpleError({
                code: 'assign_member_number',
                message: error.message,
                human: $t('%Fw'),
            });
        }
    }

    /**
     * Allocate and format a number for the locked member. KSA uses a separate
     * sequence for each organization URI and birth date prefix (`URI-DDMMYY-`).
     * Incremental numbers share a sequence per configured width and use leading zeros.
     */
    private static async createMemberNumber(
        member: Member,
        membership: MemberPlatformMembership,
    ): Promise<string> {
        if (STAMHOOFD.MEMBER_NUMBER_ALGORITHM === MemberNumberAlgorithm.KSA) {
            const birthDay = member.details.birthDay;
            if (!birthDay) {
                throw new SimpleError({
                    code: 'assign_member_number',
                    message: 'Missing birthDay',
                    human: $t('%Fx'),
                });
            }
            const day = birthDay.getDate().toString().padStart(2, '0');
            const month = (birthDay.getMonth() + 1).toString().padStart(2, '0');
            const year = birthDay.getFullYear().toString().slice(-2);
            const organization = await Organization.getByID(membership.organizationId);
            if (!organization) {
                throw new Error(`Organization with id ${membership.organizationId} not found`);
            }
            const prefix = `${organization.uri}-${day}${month}${year}-`;
            const next = await this.allocate(`member:ksa:${prefix}`, async () => {
                const rows = await SQL.select('memberNumber')
                    .from(SQL.table('members'))
                    .where(
                        new SQLWhereLike(
                            SQL.column('memberNumber'),
                            SQL.scalar(`${SQLWhereLike.escape(prefix)}%`),
                        ),
                    )
                    .fetch();
                let maximum = 0;
                for (const row of rows) {
                    const suffix = String(row.members.memberNumber).slice(prefix.length);
                    if (/^\d+$/.test(suffix)) {
                        maximum = Math.max(maximum, Number(suffix));
                    }
                }
                return maximum;
            });
            return prefix + next;
        }

        const length = STAMHOOFD.MEMBER_NUMBER_ALGORITHM_LENGTH;
        if (!length || typeof length !== 'number') {
            throw new Error(
                'When using the Incremental member number algorithm, you need to set STAMHOOFD.MEMBER_NUMBER_ALGORITHM_LENGTH in the environment.',
            );
        }
        const next = await this.allocate(`member:incremental:${length}`, async () => {
            const [row] = await SQL.select('memberNumber')
                .from(SQL.table('members'))
                .where(new SQLCharLength(SQL.column('memberNumber')), length)
                .where({ getSQL: () => "REGEXP_LIKE(`memberNumber`, '^[0-9]+$')" }, true)
                .orderBy('memberNumber', 'DESC')
                .limit(1)
                .fetch();
            return Number(row?.members.memberNumber ?? 0);
        });
        const number = next.toString().padStart(length, '0');
        if (number.length !== length) {
            throw new Error('Reached maximum member number length ' + number);
        }
        return number;
    }

    /**
     * Allocate within the member transaction, which holds the series lock until commit
     * or rollback. Only the first allocation reads existing numbers; later allocations
     * advance the counter even if the highest-numbered member has been deleted.
     *
     * @param getMaximum - Returns the largest numeric value already used in this series,
     * or zero for an empty series. For KSA, only the suffix counts.
     */
    private static async allocate(series: string, getMaximum: () => Promise<number>) {
        const next = await SequenceCounter.next(series);
        if (next === 1) {
            const maximum = await getMaximum();
            if (maximum >= next) {
                return SequenceCounter.next(series, maximum + 1);
            }
        }
        return next;
    }
}
