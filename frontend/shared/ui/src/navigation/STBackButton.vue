<template>
    <button v-if="barStyle !== 'desktop'" class="button icon navigation arrow-back" type="button" :aria-label="backText" />

    <button v-else class="button navigation" type="button">
        <span class="icon arrow-back" />
        <span>
            <slot>{{ backText }}</slot>
        </span>
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useNavigationBarStyle } from './navigationBarStyle.ts';

const $t = useTranslate();
const barStyle = useNavigationBarStyle();
const backText = $t('%Vz');
</script>
