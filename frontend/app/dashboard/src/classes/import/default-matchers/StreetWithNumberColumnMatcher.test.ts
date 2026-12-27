import { expect, test } from 'vitest';
import { MemberDetailsMatcherCategory } from '../MemberDetailsMatcherCategory';
import { StreetWithNumberColumnMatcher } from './StreetWithNumberColumnMatcher';

test.each([
    [['Demostraat 12', 'Demostraat z/n', 'Demostraat -'], true],
    [['Demostraat 12', 'Demostraat'], false],
])('a column with %j has house numbers: %s', (examples, expected) => {
    const matcher = new StreetWithNumberColumnMatcher(MemberDetailsMatcherCategory.Member);
    expect(matcher.doesMatch('Straat', examples)).toBe(expected);
});
