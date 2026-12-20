import { RisonError } from './Rison.js';
import type { StamhoofdFilter } from './StamhoofdFilterTypes.js';
import { decodeFilterFromUrl, encodeFilterForUrl } from './StamhoofdFilterUrl.js';

/**
 * Puts the filter in the query string of a URL the way a browser does, and reads it back.
 */
function throughUrl(filter: StamhoofdFilter): StamhoofdFilter {
    const query = new URLSearchParams({ filter: encodeFilterForUrl(filter) }).toString();
    const url = new URL('https://dashboard.stamhoofd.test/beheerders/test/leden/alle?' + query);
    return decodeFilterFromUrl(url.searchParams.get('filter')!);
}

function expectRoundTrip(filter: StamhoofdFilter) {
    const decoded = decodeFilterFromUrl(encodeFilterForUrl(filter));
    expect(decoded).toStrictEqual(filter);
    // toStrictEqual ignores the key order
    expect(JSON.stringify(decoded)).toBe(JSON.stringify(filter));
    expect(throughUrl(filter)).toStrictEqual(filter);
}

describe('StamhoofdFilterUrl', () => {
    test('writes a readable filter', () => {
        expect(
            encodeFilterForUrl({ $and: [{ city: { $contains: 'Gent' } }, { age: { $gte: 18 } }] }),
        ).toBe(`($and:!((city:($contains:Gent)),(age:($gte:18))))`);
        expect(encodeFilterForUrl({ birthDay: { $lt: new Date(1_734_700_000_000) } })).toBe(
            `(birthDay:($lt:($:$date,value:1734700000000)))`,
        );
    });

    describe('Operators', () => {
        test.each<[string, StamhoofdFilter]>([
            ['$eq', { firstName: { $eq: 'Jan' } }],
            ['$eq shorthand', { firstName: 'Jan' }],
            ['$neq', { firstName: { $neq: 'Jan' } }],
            ['$in', { groupId: { $in: ['a', 'b', 'c'] } }],
            ['$in with numbers and null', { status: { $in: [1, 2, null] } }],
            ['$gt', { age: { $gt: 18 } }],
            ['$gte', { age: { $gte: 18 } }],
            ['$lt', { age: { $lt: 18 } }],
            ['$lte', { age: { $lte: 18 } }],
            ['$contains', { name: { $contains: 'peeters' } }],
            ['$length', { registrations: { $length: { $gt: 0 } } }],
            ['$elemMatch', { registrations: { $elemMatch: { groupId: 'abc' } } }],
            ['$and', { $and: [{ a: 1 }, { b: 2 }] }],
            ['$or', { $or: [{ a: 1 }, { b: 2 }] }],
            ['$not', { $not: { a: 1 } }],
            ['$now', { startDate: { $lte: { $: '$now' } } }],
            [
                '$rel',
                {
                    organizationId: {
                        $in: [{ $: '$rel', value: 'abc', name: 'Scouts Prins Boudewijn' }],
                    },
                },
            ],
            [
                '$rel with type',
                {
                    groupIds: {
                        $eq: { $: '$rel', value: 'id-1', name: 'Kapoenen', type: 'Membership' },
                    },
                },
            ],
            [
                '$rel with every kind of value',
                {
                    a: {
                        $in: [
                            { $: '$rel', value: 12, name: 'Number' },
                            { $: '$rel', value: null, name: 'Null' },
                            { $: '$rel', value: true, name: 'Boolean' },
                            { $: '$rel', value: new Date(0), name: 'Date' },
                        ],
                    },
                },
            ],
            ['an unknown operator', { a: { $somethingNew: 'x' } }],
        ])('%s', (_, filter) => {
            expectRoundTrip(filter);
        });
    });

    test('nesting and relations', () => {
        expectRoundTrip({
            $and: [
                { $or: [{ firstName: { $contains: 'jan' } }, { lastName: { $contains: 'jan' } }] },
                {
                    $not: {
                        registrations: {
                            $elemMatch: {
                                $and: [
                                    { periodId: 'period-1' },
                                    {
                                        group: {
                                            $elemMatch: {
                                                type: { $in: ['Membership', 'EventRegistration'] },
                                            },
                                        },
                                    },
                                    {
                                        registeredAt: {
                                            $gte: new Date('2026-09-01T00:00:00.000Z'),
                                            $lt: new Date('2027-09-01T00:00:00.000Z'),
                                        },
                                    },
                                ],
                            },
                        },
                    },
                },
                { balances: { $elemMatch: { amountOpen: { $gt: 0 } } } },
                { details: { parents: { $length: { $gte: 2 } } } },
            ],
        });
    });

    test('a top-level array', () => {
        expectRoundTrip([{ a: 1 }, { b: { $neq: null } }]);
    });

    describe('Dates', () => {
        test.each([
            new Date(0),
            new Date(-86_400_000),
            new Date('2026-12-20T13:45:12.345Z'),
            new Date('1900-01-01T00:00:00.000Z'),
            new Date(8_640_000_000_000_000),
        ])('%s', (date) => {
            expectRoundTrip({ birthDay: { $gte: date } });
            expectRoundTrip(date);
        });

        test('keeps a Date a Date', () => {
            const decoded = decodeFilterFromUrl(encodeFilterForUrl({ a: new Date(1000) })) as {
                a: Date;
            };
            expect(decoded.a).toBeInstanceOf(Date);
            expect(decoded.a.getTime()).toBe(1000);
        });

        test('only reads the exact date shape as a Date', () => {
            expectRoundTrip({ $: '$date', value: 'not a number' });
            expect(decodeFilterFromUrl(`('$':'$date',value:5,other:1)`)).toStrictEqual({
                $: '$date',
                value: 5,
                other: 1,
            });
            expect(decodeFilterFromUrl(`('$':'$now',value:5)`)).toStrictEqual({
                $: '$now',
                value: 5,
            });
        });
    });

    describe('Values', () => {
        test.each<[string, StamhoofdFilter]>([
            ['null', null],
            ['null value', { parentId: null }],
            ['null in $eq and $neq', { $and: [{ a: { $eq: null } }, { b: { $neq: null } }] }],
            ['empty array', { groupId: { $in: [] } }],
            ['empty $and', { $and: [] }],
            ['empty object', {}],
            ['empty nested object', { a: {} }],
            ['empty string', { name: '' }],
            ['empty string in $contains', { name: { $contains: '' } }],
            ['true', { isPaid: true }],
            ['false', { isPaid: false }],
            ['boolean in $in', { a: { $in: [true, false] } }],
            ['zero', { amount: 0 }],
            ['negative integer', { amount: { $lt: -250 } }],
            ['decimal', { amount: { $gt: 12.75 } }],
            ['negative decimal', { amount: { $gt: -0.005 } }],
            ['large number', { amount: { $lt: Number.MAX_SAFE_INTEGER } }],
            ['very large number', { amount: 1e300 }],
            ['very small number', { amount: 5e-324 }],
            ['number with exponent', { amount: 1.5e-7 }],
            ['string that looks like a number', { postalCode: '9000' }],
            ['string that looks like a negative number', { a: '-12.5' }],
            ['string that looks like a Rison constant', { a: ['!t', '!f', '!n', '()', '!()'] }],
            ['strings true, false and null', { a: ['true', 'false', 'null'] }],
        ])('%s', (_, filter) => {
            expectRoundTrip(filter);
        });

        test.each([
            ' ',
            'Jan Peeters',
            '  leading and trailing  ',
            'a&b',
            'a=b',
            '#hash',
            '100%',
            '%20',
            '%',
            'a+b',
            '+',
            'what?',
            'a/b/c',
            `it's`,
            `"double"`,
            `'`,
            `''`,
            '!',
            '!!',
            `!'`,
            'a!b',
            '(',
            ')',
            '()',
            ',',
            ':',
            '*',
            '@',
            '$',
            '$and',
            '-',
            '-a',
            'café',
            'Ærø',
            'Ελληνικά',
            '日本語',
            'עברית',
            '🙂',
            '👨‍👩‍👧‍👦',
            '🇧🇪',
            'tab\there',
            'new\nline',
            '\r\n',
            '\u0000',
            '\\',
            '<script>',
            'https://www.stamhoofd.be/?a=1&b=2#c',
            'a;b',
            '~',
            '`',
            '{}',
            '[]',
            '|',
            '^',
        ])('string %j', (text) => {
            expectRoundTrip({ name: { $contains: text } });
            expectRoundTrip({ [text]: text });
        });
    });

    test('a long filter', () => {
        const ids = Array.from(
            { length: 500 },
            (_, i) => `00000000-0000-4000-8000-${i.toString().padStart(12, '0')}`,
        );
        const filter: StamhoofdFilter = {
            $or: [
                { id: { $in: ids } },
                ...ids.slice(0, 100).map((id) => ({
                    registrations: {
                        $elemMatch: {
                            groupId: {
                                $eq: {
                                    $: '$rel',
                                    value: id,
                                    name: `Groep ${id} met & en = en #`,
                                },
                            },
                        },
                    },
                })),
            ],
        };
        expect(encodeFilterForUrl(filter).length).toBeGreaterThan(20_000);
        expectRoundTrip(filter);
    });

    test('rejects values that are not part of a filter', () => {
        expect(() =>
            encodeFilterForUrl({ a: Symbol('marker') } as unknown as StamhoofdFilter),
        ).toThrow(RisonError);
        expect(() => encodeFilterForUrl({ a: () => 1 } as unknown as StamhoofdFilter)).toThrow(
            RisonError,
        );
    });

    test('skips undefined values, like JSON', () => {
        expect(
            decodeFilterFromUrl(
                encodeFilterForUrl({ a: undefined, b: 1 } as unknown as StamhoofdFilter),
            ),
        ).toStrictEqual({ b: 1 });
    });

    test.each([
        '(',
        `($and:!((a:1))`,
        `(a:'unterminated)`,
        'JSON:{"a":1}',
        '{"a":1}',
        '(a:1)trailing',
    ])('throws on broken text %j', (text) => {
        expect(() => decodeFilterFromUrl(text)).toThrow(RisonError);
    });

    describe('Random filters', () => {
        // Deterministic pseudo-random numbers (mulberry32), so a failure can be reproduced
        function createRandom(seed: number) {
            let state = seed;
            return () => {
                state = (state + 0x6d2b79f5) | 0;
                let t = Math.imul(state ^ (state >>> 15), 1 | state);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
            };
        }

        const operators = [
            '$eq',
            '$neq',
            '$in',
            '$gt',
            '$gte',
            '$lt',
            '$lte',
            '$and',
            '$or',
            '$not',
            '$elemMatch',
            '$contains',
            '$length',
            '$',
            'value',
            'name',
            'type',
        ];
        const characters = [
            ...'abcXYZ019 -_.~!\'"()*,:;@$&=+#%?/\\[]{}<>|^`\t\n',
            'é',
            'ß',
            '€',
            '日',
            '🙂',
            '👍🏽',
            '\u00a0',
            '\u2028',
        ];

        function randomFilter(random: () => number, depth: number): StamhoofdFilter {
            const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
            const randomString = () =>
                Array.from({ length: Math.floor(random() * 8) }, () => pick(characters)).join('');

            const kind = Math.floor(random() * (depth > 4 ? 6 : 9));
            switch (kind) {
                case 0:
                    return null;
                case 1:
                    return random() < 0.5;
                case 2: {
                    const n = pick([
                        0,
                        1,
                        -1,
                        42,
                        -250,
                        0.5,
                        -0.005,
                        12.75,
                        1e21,
                        1.5e-7,
                        Number.MAX_SAFE_INTEGER,
                        Number.MIN_SAFE_INTEGER,
                    ]);
                    // + 0 turns -0 into 0: like JSON, Rison has no -0
                    return random() < 0.5
                        ? n
                        : Math.round((random() - 0.5) * 1e6) / pick([1, 10, 1000]) + 0;
                }
                case 3:
                    return randomString();
                case 4:
                    return pick(['', '0', '-1', 'true', '!n', '$and']);
                case 5:
                    return new Date(Math.round((random() - 0.5) * 4e12));
                case 6:
                case 7: {
                    const result: Record<string, StamhoofdFilter> = {};
                    const count = Math.floor(random() * 4);
                    for (let i = 0; i < count; i++) {
                        result[random() < 0.6 ? pick(operators) : randomString()] = randomFilter(
                            random,
                            depth + 1,
                        );
                    }
                    return result;
                }
                default:
                    return Array.from({ length: Math.floor(random() * 4) }, () =>
                        randomFilter(random, depth + 1),
                    );
            }
        }

        test('round trip of 3000 random filters', { timeout: 30_000 }, () => {
            const random = createRandom(1843);
            for (let i = 0; i < 3000; i++) {
                const filter = randomFilter(random, 0);
                try {
                    expectRoundTrip(filter);
                } catch (e) {
                    throw new Error(`Random filter ${i} failed: ${encodeFilterForUrl(filter)}`, {
                        cause: e,
                    });
                }
            }
        });

        test(
            'broken text never throws anything other than a RisonError',
            { timeout: 30_000 },
            () => {
                const random = createRandom(42);
                for (let i = 0; i < 2000; i++) {
                    const text = encodeFilterForUrl(randomFilter(random, 0));
                    const position = Math.floor(random() * (text.length + 1));
                    const broken =
                        random() < 0.5
                            ? text.slice(0, position)
                            : text.slice(0, position) +
                              characters[Math.floor(random() * characters.length)] +
                              text.slice(position);
                    try {
                        decodeFilterFromUrl(broken);
                    } catch (e) {
                        expect(e).toBeInstanceOf(RisonError);
                    }
                }
            },
        );
    });
});
