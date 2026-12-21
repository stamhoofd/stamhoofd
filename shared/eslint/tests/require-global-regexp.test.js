import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import requireGlobalRegexp from '../src/rules/require-global-regexp.js';

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester().run('require-global-regexp', requireGlobalRegexp, {
    valid: [
        'value.replaceAll(/foo/g, "x");',
        'value.replaceAll("foo", "x");',
        'value.matchAll(/foo/gi);',
        'value.replace(/foo/, "x");',
    ],
    invalid: [
        { code: 'value.replaceAll(/foo/, "x");', errors: [{ messageId: 'missingFlag' }] },
        { code: 'value?.matchAll(/foo/i);', errors: [{ messageId: 'missingFlag' }] },
    ],
});
