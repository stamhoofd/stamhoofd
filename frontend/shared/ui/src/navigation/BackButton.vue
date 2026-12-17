<template>
    <button v-if="isIOS || isAndroid" class="button icon navigation arrow-back" type="button" />

    <button v-else class="button navigation" type="button">
        <span class="icon arrow-back" />
        <span>
            <slot>{{ backText }}</slot>
        </span>
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/frontend-i18n/I18nController';
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';

const $t = useTranslate();
const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
const backText = $t('%Vz');
</script>
