import { expect, it } from 'vitest';
import { describeQuery } from './describeQuery.js';

it.each([
    ['SELECT `payments`.* FROM `payments` WHERE `id` = ? LIMIT 1', 'SELECT', 'payments'],
    ['INSERT INTO `payments` SET ?', 'INSERT', 'payments'],
    ['INSERT IGNORE INTO payments (id) VALUES (?)', 'INSERT', 'payments'],
    ['UPDATE `payments` SET ? WHERE `id` = ?', 'UPDATE', 'payments'],
    ['UPDATE LOW_PRIORITY `payments` SET ?', 'UPDATE', 'payments'],
    ['DELETE FROM `payments` WHERE `id` = ?', 'DELETE', 'payments'],
    ['select 1 from (select id from payments) a', 'SELECT', 'payments'],
    ['CREATE TABLE IF NOT EXISTS `payments` (`id` int)', 'CREATE', 'payments'],
    ['SELECT * FROM `statistics`.`payments`', 'SELECT', 'statistics.payments'],
    ['EXPLAIN SELECT * FROM `payments`', 'EXPLAIN', 'payments'],
    ['(SELECT `id` FROM `payments`) UNION (SELECT 1)', undefined, 'payments'],
    ['SELECT 1', 'SELECT', undefined],
])('finds the operation and table of %s', (sql, verb, table) => {
    expect(describeQuery(sql)).toEqual({ text: sql, verb, table });
});

it.each([
    ["WHERE a = 'secret' AND b = 5", 'WHERE a = ? AND b = 5'],
    [String.raw`WHERE a = 'it\'s secret' AND b = "a ""secret"""`, 'WHERE a = ? AND b = ?'],
    ["WHERE a = 'it''s secret'", 'WHERE a = ?'],
    ["WHERE a = 'secret", 'WHERE a = ?'],
    ["WHERE a = 'secret\\", 'WHERE a = ?'],
    ["SELECT 1 -- don't\nWHERE a = 'secret'", 'SELECT 1  \nWHERE a = ?'],
    ["SELECT 1 /* don't */ WHERE a = 'secret'", 'SELECT 1   WHERE a = ?'],
    [
        "SELECT /*+ MAX_EXECUTION_TIME(5000) */ a WHERE a = 'secret'",
        'SELECT /*+ MAX_EXECUTION_TIME(5000) */ a WHERE a = ?',
    ],
    ["SELECT /*+ SET_VAR(a = 'secret') */ a", 'SELECT   a'],
    ["SELECT `it's` WHERE a = 'secret'", "SELECT `it's` WHERE a = ?"],
    [`JSON_EXTRACT(a, "$.value.name", '$[*]')`, `JSON_EXTRACT(a, "$.value.name", '$[*]')`],
    ["WHERE password = '$2b$10$secret'", 'WHERE password = ?'],
    ['WHERE a IN (?, ?, ?, ?, ?, ?) AND b IN (?, ?)', 'WHERE a IN (?, ...) AND b IN (?, ?)'],
])('hides the values in %s', (sql, text) => {
    expect(describeQuery(sql).text).toBe(text);
});

it('limits the length of the text', () => {
    expect(describeQuery('SELECT ' + 'a'.repeat(20_000)).text).toHaveLength(10_003);
});
