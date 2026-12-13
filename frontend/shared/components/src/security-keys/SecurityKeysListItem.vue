<template>
    <STListItem :selectable="true" class="left-center" data-testid="open-security-keys" @click="openSecurityKeys()">
        <template #left>
            <img src="@stamhoofd/assets/images/illustrations/lock-with-key.svg">
        </template>
        <h2 class="style-title-list">
            {{ $t('Beveiligingssleutels') }}
        </h2>
        <p class="style-description">
            {{ $t('Beheer de sleutels waarmee gevoelige gegevens worden versleuteld.') }}
        </p>
        <template #right>
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { useShow } from '@stamhoofd/browser-navigation';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import STListItem from '#layout/STListItem.vue';

const show = useShow();

async function openSecurityKeys() {
    await show({
        components: [
            AsyncComponent(() => import('./SecurityKeysView.vue'), {}),
        ],
    });
}
</script>
