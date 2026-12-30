import { RuleTester } from 'eslint';
import vueParser from 'vue-eslint-parser';
import { describe, it } from 'vitest';
import noDynamicT from '../src/rules/no-dynamic-t.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: vueParser,
    },
});

const errors = [{ messageId: 'dynamic' }];

ruleTester.run('no-dynamic-t', noDynamicT, {
    valid: [
        `const a = $t('%a7I');`,
        `const a = $t('Opslaan', { name });`,
        'const a = $t(`%a7I`);',
        `const a = this.$t('%a7I');`,
        `const a = isNew ? $t('Toevoegen') : $t('Opslaan');`,
        'const a = translate(key);',
        {
            filename: 'test.vue',
            code: '<template><STInput :label="$t(`%Gz`)" /></template>',
        },
    ],
    invalid: [
        { code: 'const a = $t(key);', errors },
        { code: 'const a = i18n.$t(key, { name });', errors },
        { code: 'const a = $t(`%${key}`);', errors },
        { code: `const a = $t('%a' + key);`, errors },
        { code: `const a = $t(('Opslaan'));`, errors },
        { code: `const a = $t(isNew ? 'Toevoegen' : 'Opslaan');`, errors },
        {
            filename: 'test.vue',
            code: '<template><p>{{ $t(label) }}</p></template>',
            errors,
        },
        {
            filename: 'test.vue',
            code: '<script setup>const a = $t(label);</script>',
            errors,
        },
    ],
});
