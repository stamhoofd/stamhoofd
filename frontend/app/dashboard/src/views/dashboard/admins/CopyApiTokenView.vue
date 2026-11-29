<template>
    <div class="st-view" data-testid="copy-api-token-view">
        <STNavigationBar :title="$t(`%1r`)" />

        <main>
            <h1>
                {{ $t('%K6') }}
            </h1>

            <p>
                {{ $t('%K7') }}
            </p>

            <STInputBox class="max" :title="$t(`%K9`)">
                <div v-copyable class="input-icon-container right icon copy gray">
                    <div class="token-input input selectable">
                        <div>{{ user.token }}</div>
                    </div>
                </div>
            </STInputBox>
            <p class="style-description-small">
                {{ $t('%1JJ') }} {{ formatDate(user.createdAt) }}
                <template v-if="user.expiresAt">
                    {{ $t('%K4') }} {{ formatDate(user.expiresAt) }}
                </template>
            </p>
        </main>

        <STToolbar>
            <template #right>
                <button class="button primary" type="button" @click="dismiss()">
                    {{ $t('%K8') }}
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';
import type { ApiUserWithToken } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

defineProps<{
    user: ApiUserWithToken;
}>();

const dismiss = useDismiss();
const formatDate = Formatter.date.bind(Formatter);

async function shouldNavigateAway() {
    return await CenteredMessage.confirm($t('Heb je jouw key opgeslagen?'), $t('Ja, opgeslagen'), $t('Je kan jouw API-key hierna nooit meer bekijken.'));
}

defineExpose({ shouldNavigateAway });
</script>

<style lang="scss">
    .token-input.input:not(textarea) {
        padding: 5px 0;
        padding-right: 40px;
        padding-left: 10px;
        height: auto;

        text-overflow: clip;
        overflow: visible;
        white-space: pre-wrap;
        word-break: break-all;
    }
</style>
