<template>
    <STErrorsDefault />
    <STMessageBox data-testid="security-key-unlock-prompt">
        <span v-if="state === 'waiting'" data-testid="security-key-unlock-waiting">{{ $t('Wacht op je beveiligingssleutel. Volg de stappen van je browser.') }}</span>
        <span v-else-if="state === 'cancelled'" data-testid="security-key-unlock-cancelled">{{ $t('Ontgrendelen geannuleerd. Je kan opnieuw proberen. Heb je zelf geen beveiligingssleutel? Een hoofdbeheerder kan er een toevoegen op jouw toestel.') }}</span>
        <template v-else>
            {{ $t('Deze gegevens zijn versleuteld. Gebruik je beveiligingssleutel om ze te openen.') }}
        </template>
        <template #button>
            <STButton variant="outline" size="small" :loading="state === 'waiting'" data-testid="security-key-unlock" @click="start">
                {{ $t('Ontgrendelen') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script lang="ts" setup>
import { useSecurityKeyUnlock } from '@stamhoofd/frontend-security-keys/useSecurityKeyUnlock.ts';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';

import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';

/**
 * Asks the user to touch a security key, to open the encrypted data of the view. Show it while
 * `useSecurityKeyUnlock().privateKey` is null: it is unlocked for every view of the session at once.
 */
const errors = useErrors();
const { state, unlock } = useSecurityKeyUnlock();

async function start() {
    if (state.value === 'waiting') {
        return;
    }
    errors.clear();
    try {
        await unlock();
    } catch (error) {
        errors.handle({ error });
    }
}
</script>
