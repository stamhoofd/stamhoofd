<template>
    <STMessageBox>
        {{ isNative ? text : $t('Stripe opent in een nieuw tabblad.') + ' ' + text }}
        <template #button>
            <STButton variant="outline" size="small" icon="book" :href="$domains.getDocs('stripe')" target="_blank">
                {{ $t('Lees de gids') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script lang="ts" setup>
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';

defineProps<{
    /** Translated: what to do or prepare at Stripe. */
    text: string;
}>();

const isNative = AppManager.shared.isNative;
</script>
