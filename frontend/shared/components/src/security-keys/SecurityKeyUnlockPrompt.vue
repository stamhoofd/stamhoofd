<template>
    <STMessageBox data-testid="security-key-unlock-prompt">
        {{ $t('Deze gegevens zijn versleuteld. Raak je beveiligingssleutel aan om ze te openen.') }}
    </STMessageBox>
    <STErrorsDefault />
    <STSecondaryText v-if="state === 'waiting'" :label="$t('Wacht op je beveiligingssleutel. Volg de stappen van je browser.')" icon="key" data-testid="security-key-unlock-waiting" />
    <STSecondaryText v-else-if="state === 'cancelled'" :label="$t('Ontgrendelen geannuleerd. Je kan opnieuw proberen.')" data-testid="security-key-unlock-cancelled" />
    <STButton variant="primary" icon="key" :loading="state === 'waiting'" data-testid="security-key-unlock" @click="start">
        {{ $t('Ontgrendelen met beveiligingssleutel') }}
    </STButton>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';

import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useSecurityKeyUnlock } from './useSecurityKeyUnlock.ts';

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
