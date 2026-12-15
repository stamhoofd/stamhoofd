import { Database, Migration } from '@stamhoofd/node-database';
import { SQL } from '@stamhoofd/node-sql';

import { getIdentityHash } from '../helpers/identityHash.js';
import { Member } from '../models/Member.js';

/**
 * Fills the hash for members that already existed.
 *
 * Through the same helper the model writes, rather than an equivalent SHA2() in SQL: a second implementation
 * that only has to be right once is still a second implementation, and this one would be the harder of the two
 * to notice drifting.
 */
export async function backfillIdentityHashes(): Promise<number> {
    const batchSize = 1000;
    let lastId = '';
    let updated = 0;

    for (;;) {
        const rows = await SQL.select(
            SQL.column('members', 'id'),
            SQL.column('members', 'firstName'),
            SQL.column('members', 'lastName'),
            SQL.column('members', 'birthDay'),
        )
            .from(SQL.table(Member.table))
            .where(SQL.column('members', 'identityHash'), null)
            .where(SQL.column('members', 'id'), '>', lastId)
            .orderBy(SQL.column('members', 'id'))
            .limit(batchSize)
            .fetch();

        if (rows.length === 0) {
            return updated;
        }

        const hashes = rows.map((row) => {
            const member = row['members'] as {
                id: string;
                firstName: string | null;
                lastName: string | null;
                birthDay: string | null;
            };

            return { id: member.id, identityHash: getIdentityHash(member) };
        });

        const [result] = await Database.instance.update(
            `UPDATE members
             JOIN JSON_TABLE(?, '$[*]' COLUMNS (
                 id VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci PATH '$.id',
                 identityHash CHAR(64) CHARACTER SET ascii PATH '$.identityHash'
             )) AS hashes ON hashes.id = members.id
             SET members.identityHash = hashes.identityHash
             WHERE members.identityHash IS NULL`,
            [JSON.stringify(hashes)],
        );

        updated += result.affectedRows;
        lastId = hashes[hashes.length - 1].id;
    }
}

export default new Migration(async () => {
    Migration.output.log('');
    const updated = await backfillIdentityHashes();
    Migration.output.log(`Backfilled the judicial identity hash of ${updated} members.`);
});
