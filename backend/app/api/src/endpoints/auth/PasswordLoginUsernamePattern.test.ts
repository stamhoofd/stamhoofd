import { Database } from '@stamhoofd/node-database';

import { PASSWORD_LOGIN_USERNAME_PATTERN } from './CreateTokenEndpoint.js';

/**
 * The password login limiter is keyed on the lowercased username. That is only safe when MySQL
 * never matches two usernames that differ after lowercasing to the same users.email value.
 */
describe('PASSWORD_LOGIN_USERNAME_PATTERN', () => {
    // Every single character the pattern accepts
    const characters: string[] = [];
    for (let code = 0; code <= 0x10ffff; code++) {
        const character = String.fromCodePoint(code);
        if (PASSWORD_LOGIN_USERNAME_PATTERN.test(character)) {
            characters.push(character);
        }
    }

    async function getWeights(strings: string[], collation: string) {
        const [rows] = await Database.select(
            `SELECT t.i AS i, HEX(WEIGHT_STRING(t.s COLLATE ${collation})) AS w FROM JSON_TABLE(?, '$[*]' COLUMNS (i FOR ORDINALITY, s VARCHAR(16) CHARACTER SET utf8mb4 PATH '$')) t`,
            [JSON.stringify(strings)],
        );

        const weights = new Map<string, string>();
        for (const row of rows) {
            const { i, w } = { ...row[''], ...row['t'] } as { i: number; w: string };
            weights.set(strings[i - 1]!, w);
        }
        return weights;
    }

    async function getEmailCollation() {
        const [rows] = await Database.select(
            `SELECT (
                SELECT COLLATION_NAME FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email'
            ) AS c`,
        );
        return rows[0]['']['c'] as string;
    }

    test('only accepts printable ASCII without spaces', () => {
        expect(characters).toHaveLength(94);
        expect(characters[0]).toBe('!');
        expect(characters.at(-1)).toBe('~');
        expect(PASSWORD_LOGIN_USERNAME_PATTERN.test('a'.repeat(255))).toBe(true);

        for (const username of [
            '',
            ' ',
            'a b',
            'a ',
            'ï',
            'a\u200B',
            'a\u0000',
            'a\n',
            '😀',
            'a'.repeat(256),
        ]) {
            expect(PASSWORD_LOGIN_USERNAME_PATTERN.test(username)).toBe(false);
        }
    });

    test('MySQL only treats accepted usernames as equal when they are equal after lowercasing', async () => {
        const collations = new Set([
            await getEmailCollation(),
            // The collations users.email has or had in production
            'utf8mb4_0900_ai_ci',
            'utf8mb4_unicode_ci',
        ]);

        for (const collation of collations) {
            const weights = await getWeights(characters, collation);

            // No character is ignored, and two characters only compare equal when they are the
            // same letter in another case
            for (const a of characters) {
                expect(weights.get(a), `${collation} ${a}`).toMatch(/^[0-9A-F]{4}$/);

                for (const b of characters) {
                    expect(weights.get(a) === weights.get(b), `${collation} ${a} ${b}`).toBe(
                        a.toLowerCase() === b.toLowerCase(),
                    );
                }
            }

            // No character compares as a space: collations that pad, such as
            // utf8mb4_unicode_ci, ignore spaces at the end
            const space = (await getWeights([' '], collation)).get(' ');
            expect(space).toMatch(/^[0-9A-F]{4}$/);
            for (const a of characters) {
                expect(weights.get(a), `${collation} ${a}`).not.toBe(space);
            }

            // Characters never combine: a string compares as its characters one by one
            const pairs = characters.flatMap((a) => characters.map((b) => a + b));
            const pairWeights = await getWeights(pairs, collation);

            for (const pair of pairs) {
                expect(pairWeights.get(pair), `${collation} ${pair}`).toBe(
                    weights.get(pair[0]!)! + weights.get(pair[1]!)!,
                );
            }
        }
    });
});
