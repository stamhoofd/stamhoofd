import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import vueParser from 'vue-eslint-parser';
import rule from '../src/rules/view-action-next-step.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        parser: vueParser,
        parserOptions: { parser: tseslint.parser },
    },
});

const errors = [{ messageId: 'useNext' }];

ruleTester.run('view-action-next-step', rule, {
    valid: [
        { filename: 'a.ts', code: `const action = { type: 'next', text: $t('Doorgaan naar betalen') };` },
        { filename: 'a.ts', code: `const action = { type: 'action', text: $t('Aanrekenen') };` },
        // An object that is not a view action
        { filename: 'a.ts', code: `const other = { type: 'button', text: $t('%16p') };` },
        { filename: 'a.vue', code: `<template><SaveView :action="{ type: 'next' }" /></template>` },
    ],
    invalid: [
        { filename: 'a.ts', code: `const action = { type: 'action', text: $t('%16p') };`, errors },
        { filename: 'a.ts', code: `const action = { type: 'finish', text: $t('Volgende') };`, errors },
        { filename: 'a.ts', code: 'const action = { type: \'action\', text: $t(`%16p`) };', errors },
        { filename: 'a.ts', code: `const action = { type: 'action', text: isLast ? $t('Betalen') : $t('%19q') };`, errors },
        { filename: 'a.vue', code: `<template><SaveView :action="{ type: 'destructive', text: $t('Doorgaan') }" /></template>`, errors },
        { filename: 'a.vue', code: `<script setup lang="ts">const action = { type: 'action', text: $t('%16p') };</script>`, errors },
    ],
});
