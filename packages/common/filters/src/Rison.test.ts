import type { RisonValue } from './Rison.js';
import { decodeRison, encodeRison, RisonError } from './Rison.js';

describe('Rison', () => {
    // Examples from the Rison specification (https://github.com/Nanonid/rison)
    const specExamples: [RisonValue, string][] = [
        [{ a: 0, b: 1 }, '(a:0,b:1)'],
        [{ a: 0, b: 'foo', c: '23skidoo' }, `(a:0,b:foo,c:'23skidoo')`],
        [true, '!t'],
        [false, '!f'],
        [null, '!n'],
        ['', `''`],
        [1.5, '1.5'],
        [-3, '-3'],
        [1e30, '1e30'],
        [1e-30, '1e-30'],
        ['a', 'a'],
        ['0a', `'0a'`],
        ['abc def', `'abc def'`],
        [{}, '()'],
        [{ a: 0 }, '(a:0)'],
        [{ id: null, type: '/common/document' }, '(id:!n,type:/common/document)'],
        [[], '!()'],
        [[true, false, null, ''], `!(!t,!f,!n,'')`],
        ['-h', `'-h'`],
        ['a-z', 'a-z'],
        ['wow!', `'wow!!'`],
        ['domain.com', 'domain.com'],
        ['user@domain.com', `'user@domain.com'`],
        ['US $10', `'US $10'`],
        ['$10', '$10'],
        [`can't`, `'can!'t'`],
        ['Control-F: \u0006', `'Control-F: \u0006'`],
        ['Unicode: \u0beb', `'Unicode: \u0beb'`],
    ];

    test.each(specExamples)('encodes %j as %s and back', (value, rison) => {
        expect(encodeRison(value)).toBe(rison);
        expect(decodeRison(rison)).toStrictEqual(value);
    });

    test('keeps the key order of objects', () => {
        const encoded = encodeRison({ b: 1, a: 2, c: { z: 1, y: 2 } });
        expect(encoded).toBe('(b:1,a:2,c:(z:1,y:2))');
        expect(Object.keys(decodeRison(encoded) as object)).toEqual(['b', 'a', 'c']);
    });

    test('quotes keys that are not valid ids', () => {
        expect(encodeRison({ $and: [], 'a b': 1, '': 2, '12': 3 })).toBe(
            `('12':3,$and:!(),'a b':1,'':2)`,
        );
    });

    test('reads standard Rison, where $ needs quotes', () => {
        expect(decodeRison(`('$and':!((a:('$eq':'$x'))))`)).toStrictEqual({
            $and: [{ a: { $eq: '$x' } }],
        });
    });

    test('skips undefined values in objects, like JSON', () => {
        expect(encodeRison({ a: undefined, b: 1 } as unknown as RisonValue)).toBe('(b:1)');
    });

    test('writes numbers that are not finite as null, like JSON', () => {
        expect(encodeRison(Number.NaN)).toBe('!n');
        expect(encodeRison(Number.POSITIVE_INFINITY)).toBe('!n');
    });

    test('stores a __proto__ key as a normal key', () => {
        const decoded = decodeRison(`('__proto__':(polluted:!t))`) as Record<string, unknown>;
        expect(Object.keys(decoded)).toEqual(['__proto__']);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
        expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype);
    });

    test.each([
        ['', 'Unexpected end'],
        ['(', 'Unexpected end'],
        ['(a', 'Expected :'],
        ['(a:', 'Unexpected end'],
        ['(a:1', 'Unexpected end'],
        ['(a:1;b:2)', 'Expected , or )'],
        ['(a:1,)', 'Unexpected character'],
        ['!(1,2', 'Unexpected end'],
        ['!x', 'Unknown ! value'],
        ['!', 'Unknown ! value'],
        [`'abc`, 'Unterminated string'],
        [`'a!b'`, 'Invalid ! escape'],
        ['-', 'Invalid number'],
        ['-a', 'Invalid number'],
        ['1.', 'Unexpected character'],
        ['abc def', 'Unexpected character'],
        ['(a:1))', 'Unexpected character'],
        ['a b', 'Unexpected character'],
        [')', 'Unexpected character'],
        ['((a:1):2)', 'Unexpected character'],
        [`(1:a)`, 'Unexpected character'],
    ])('rejects %j', (text, message) => {
        expect(() => decodeRison(text)).toThrow(RisonError);
        expect(() => decodeRison(text)).toThrow(message);
    });
});
