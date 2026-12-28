import { logs, SeverityNumber } from '@opentelemetry/api';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { Migration } from '@stamhoofd/node-database';
import { Member } from '@stamhoofd/models';
import { SQL, SQLSelect } from '@stamhoofd/node-sql';
import { mergeTwoMembers } from '../helpers/MemberMerger.js';

const logger = logs.getLogger('@stamhoofd/backend');

type MergeType = {
    a: {
        id: string;
        firstName: string;
        lastName: string;
        createdAt: Date;
    };
    b: {
        id: string;
        createdAt: Date;
    };
};

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    if (STAMHOOFD.platformName.toLowerCase() !== 'stamhoofd') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped: duplicate member migration already ran',
        });
        return;
    }

    const q = new SQLSelect(
        (row: SQLResultNamespacedRow): MergeType => {
            return {
                a: {
                    id: row['a'].id as string,
                    firstName: row['a'].firstName as string,
                    lastName: row['a'].lastName as string,
                    createdAt: row['a'].createdAt as Date,
                },
                b: {
                    id: row['b'].id as string,
                    createdAt: row['b'].createdAt as Date,
                },
            };
        },
        SQL.wildcard('a'),
        SQL.wildcard('b'),
    )
        .from(Member.table, 'a')
        .join(
            SQL.join(Member.table, 'b')
                .where(SQL.column('b', 'id'), '!=', SQL.column('a', 'id'))
                .andWhere(SQL.column('b', 'firstName'), SQL.column('a', 'firstName'))
                .andWhere(SQL.column('b', 'lastName'), SQL.column('a', 'lastName'))
                .andWhere(SQL.column('b', 'birthDay'), SQL.column('a', 'birthDay')),
        )
        .where(
            SQL.where(SQL.column('a', 'createdAt'), '<', SQL.column('b', 'createdAt')).or(
                SQL.where(SQL.column('b', 'createdAt'), SQL.column('a', 'createdAt')).and(
                    SQL.column('a', 'id'),
                    '<',
                    SQL.column('b', 'id'),
                ),
            ),
        )
        .orderBy(SQL.column('a', 'createdAt'), 'ASC');

    if (STAMHOOFD.userMode === 'organization') {
        q.where(SQL.column('b', 'organizationId'), SQL.column('organizationId'));
    }

    const duplicates = await q.fetch();

    const deletedSet = new Set<string>();
    const mergedIntoSet = new Set<string>();

    for (const duplicate of duplicates) {
        if (mergedIntoSet.has(duplicate.b.id)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Found a chained duplicate member in the wrong order',
            });
            continue; // Already merged this one
        }

        if (deletedSet.has(duplicate.b.id)) {
            continue; // Already deleted this one
        }

        if (deletedSet.has(duplicate.a.id)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Skipped a duplicate member that was already deleted',
            });
            continue; // Already deleted this one
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Found a pair of duplicate members',
        });
        deletedSet.add(duplicate.b.id);
        mergedIntoSet.add(duplicate.a.id);

        // Run the merge
        const [memberA] = await Member.getBlobByIds(duplicate.a.id);
        const [memberB] = await Member.getBlobByIds(duplicate.b.id);

        if (memberA.details.name !== memberB.details.name) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Member names do not match',
            });
            continue; // Names do not match, cannot merge
        }

        if (
            memberA.details.birthDayFormatted === null ||
            memberA.details.birthDayFormatted !== memberB.details.birthDayFormatted
        ) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Member birthday do not match',
            });
            continue; // Names do not match, cannot merge
        }

        if (!shouldCheckIfMemberIsDuplicate(memberA)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Skipping merge because not eligible for duplicate check',
            });
            continue;
        }

        await mergeTwoMembers(memberA, memberB, {
            updateDocuments: false,
            // The table of the judicial records is created by a later migration
            removeJudicialRecord: false,
        });
    }
});

function shouldCheckIfMemberIsDuplicate(put: Member): boolean {
    if (put.details.firstName === '???') {
        return false;
    }

    if (put.details.name.length <= 3) {
        return false;
    }

    const age = put.details.age;
    // do not check if member is duplicate for historical members
    return age !== null && age < 81;
}
