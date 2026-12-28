<template>
    <STView :title="$t('Beveiligingssleutel toevoegen')" data-testid="add-security-key-view">
        <STErrorsDefault />
        <template v-if="secondTouch !== 'none'">
            <STMessageBox v-if="secondTouch === 'waiting'" data-testid="security-key-second-touch">
                {{ $t('Je sleutel is aangemaakt. Raak hem nog een keer aan om het toevoegen af te ronden.') }}
            </STMessageBox>
            <STMessageBox v-else variant="warning" data-testid="security-key-second-touch-failed">
                {{ $t('De sleutel is nog niet toegevoegd: de tweede aanraking is niet gelukt. Raak hem opnieuw aan om het toevoegen af te ronden.') }}
            </STMessageBox>
        </template>
        <template v-else>
            <STSecondaryText :label="$t('Dit kan een passkey zijn op je computer of telefoon, of een aparte hardware key zoals een YubiKey. Geef de sleutel een naam waaraan je hem herkent. Daarna vraagt je browser twee keer om hem te bevestigen.')" />
            <STInputBox v-slot="{ id, describedBy }" :title="$t('Naam')" error-fields="name">
                <STInput :id="id" v-model="name" :placeholder="$t('Bv. Laptop secretariaat')" :aria-describedby="describedBy" :disabled="loading" autocomplete="off" data-testid="security-key-name" @keydown.enter.prevent="add" />
            </STInputBox>
        </template>

        <template #toolbar-right>
            <template v-if="secondTouch !== 'none'">
                <STButton v-if="secondTouch === 'failed'" data-testid="security-key-second-touch-cancel" @click="answerSecondTouch(false)">
                    {{ $t('Annuleren') }}
                </STButton>
                <STButton variant="primary" icon="key" :loading="secondTouch === 'waiting'" data-testid="security-key-second-touch-retry" @click="answerSecondTouch(true)">
                    {{ $t('Opnieuw aanraken') }}
                </STButton>
            </template>
            <STButton v-else variant="primary" icon="key" :loading="loading" data-testid="add-security-key-submit" @click="add">
                {{ $t('Sleutel toevoegen') }}
            </STButton>
        </template>
    </STView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useRegisterSecurityKey } from '@stamhoofd/frontend-security-keys/useRegisterSecurityKey.ts';
import type { EncryptionKey } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { onBeforeUnmount, ref } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import STInputBox from '#inputs/STInputBox.vue';

const props = defineProps<{
    /** Called with the key the server stored, before this view closes. */
    onAdded: (key: EncryptionKey) => void | Promise<void>;
}>();

const MAX_NAME_LENGTH = 100;

const errors = useErrors();
const registerSecurityKey = useRegisterSecurityKey(useFreshAction());
const dismiss = useDismiss();

const name = ref('');
const loading = ref(false);

/**
 * Every key needs a second touch after the credential was created. Until it succeeds, the key is
 * not added.
 */
const secondTouch = ref<'none' | 'waiting' | 'failed'>('none');
let answer: ((retry: boolean) => void) | null = null;

function answerSecondTouch(retry: boolean) {
    answer?.(retry);
    answer = null;
}
onBeforeUnmount(() => answerSecondTouch(false));

function validateName() {
    const trimmed = name.value.trim();
    if (trimmed.length === 0) {
        throw new SimpleError({ code: 'invalid_field', field: 'name', message: 'A name is required', human: $t('Geef de beveiligingssleutel een naam.') });
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
        throw new SimpleError({ code: 'invalid_field', field: 'name', message: 'The name is too long', human: $t('De naam van de beveiligingssleutel is te lang.') });
    }
    return trimmed;
}

async function add() {
    if (loading.value) {
        return;
    }
    loading.value = true;
    errors.clear();

    try {
        const key = await registerSecurityKey({
            name: validateName(),
            secondTouch: {
                onStart: () => {
                    secondTouch.value = 'waiting';
                },
                onFailed: () => new Promise<boolean>((resolve) => {
                    secondTouch.value = 'failed';
                    answer = resolve;
                }),
            },
        });
        if (!key) {
            // Cancelled in the browser: the user can try again
            return;
        }
        await props.onAdded(key);
        Toast.success(key.isPending
            ? $t('De beveiligingssleutel is toegevoegd en wacht op goedkeuring.')
            : $t('De beveiligingssleutel is toegevoegd.')).show();
        await dismiss({ force: true });
    } catch (error) {
        errors.handle({ error });
    } finally {
        loading.value = false;
        secondTouch.value = 'none';
    }
}
</script>
