<template>
    <STListItem selectable class="left-center" data-testid="open-security-keys" @click="openSecurityKeys">
        <template #left>
            <STThumbnail icon="key" size="large" />
        </template>
        <STTableRowTitle :title="$t('Beveiligingssleutels')" />
        <STSecondaryText :label="$t('Beheer de sleutels waarmee gevoelige data versleuteld wordt.')" />
        <template #right>
            <STIcon name="arrow-right-small" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { useShow } from '@stamhoofd/browser-navigation';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

import { AsyncComponent } from '#containers/AsyncComponent.ts';

const show = useShow();

async function openSecurityKeys() {
    await show({
        components: [
            AsyncComponent(() => import('./SecurityKeysView.vue'), {}),
        ],
    });
}
</script>
