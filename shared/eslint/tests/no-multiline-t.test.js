import { RuleTester } from 'eslint';
import vueParser from 'vue-eslint-parser';
import { describe, it } from 'vitest';
import noMultilineT from '../src/rules/no-multiline-t.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: vueParser,
    },
});

ruleTester.run('no-multiline-t', noMultilineT, {
    valid: [
        `const a = $t('%a7I');`,
        `const a = $t('%a4s', { retryAfter });`,
        {
            // A multi-line replacement object is fine as long as it starts on the same line.
            code: `const a = $t('%a9K', {
    name: 'test',
});`,
        },
        `const a = this.$t('%a7I');`,
        {
            // Replacements may go on their own lines.
            code: `const a = $t('%a7b',
    { minutes: 1 },
);`,
        },
        {
            // Other calls are not affected.
            code: `const a = translate(
    '%a7I',
);`,
        },
        {
            filename: 'test.vue',
            code: `<template>
    <p>{{ $t('%a44') }}</p>
</template>`,
        },
    ],
    invalid: [
        {
            code: `const error = {
    human: $t(
        '%a7I',
    ),
};`,
            output: `const error = {
    human: $t('%a7I'),
};`,
            errors: [{ messageId: 'multiline' }],
        },
        {
            code: `const a = $t(
    '%a4s',
    { retryAfter },
);`,
            output: `const a = $t('%a4s',
    { retryAfter },
);`,
            errors: [{ messageId: 'multiline' }],
        },
        {
            code: `const a = $t(
    '%a9K',
    {
        name: 'test',
    },
);`,
            output: `const a = $t('%a9K',
    {
        name: 'test',
    },
);`,
            errors: [{ messageId: 'multiline' }],
        },
        {
            code: `const a = this.$t(
    '%a7I'
);`,
            output: `const a = this.$t('%a7I');`,
            errors: [{ messageId: 'multiline' }],
        },
        {
            // A comment would be lost, so only report.
            code: `const a = $t(
    // Comment
    '%a7I',
);`,
            output: null,
            errors: [{ messageId: 'multiline' }],
        },
        {
            filename: 'test.vue',
            code: `<template>
    <p>
        {{
            $t(
                "%a44",
            )
        }}
    </p>
</template>`,
            output: `<template>
    <p>
        {{
            $t("%a44")
        }}
    </p>
</template>`,
            errors: [{ messageId: 'multiline' }],
        },
        {
            filename: 'test.vue',
            code: `<script setup>
const a = $t(
    '%a7I',
);
</script>`,
            output: `<script setup>
const a = $t('%a7I');
</script>`,
            errors: [{ messageId: 'multiline' }],
        },
    ],
});
