import { RegisteredCompany } from './RegisteredCompany.js';

describe('RegisteredCompany', () => {
    test.each([
        ['0411905847', '0411905847'],
        ['BE 0411.905.847', '0411905847'],
        ['411905847', '0411905847'],
        // Checksum 97
        ['0100007097', '0100007097'],
        ['041190584', null],
        ['0411905848', null],
        ['1411905', null],
        ['', null],
    ])('the number %s is parsed as %s', (value, expected) => {
        expect(RegisteredCompany.parseNumber(value)).toBe(expected);
    });
});
