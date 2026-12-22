<template>
    <STView :title="$t('Beveiligingssleutel toevoegen')" :description="$t('Geef de sleutel een naam waaraan je hem herkent. Daarna vraagt je browser om de sleutel aan te raken of te bevestigen.')" data-testid="add-security-key-view">
        <STErrorsDefault />
        <STSection v-if="secondTouch !== 'none'">
            <STMessageBox v-if="secondTouch === 'waiting'" data-testid="security-key-second-touch">
                {{ $t('Je sleutel is aangemaakt. Raak hem nog een keer aan om het toevoegen af te ronden.') }}
            </STMessageBox>
            <STMessageBox v-else variant="warning" data-testid="security-key-second-touch-failed">
                {{ $t('De sleutel is nog niet toegevoegd: de tweede aanraking is niet gelukt. Raak hem opnieuw aan om het toevoegen af te ronden.') }}
            </STMessageBox>
            <STButton variant="primary" width="full" icon="key" :loading="secondTouch === 'waiting'" data-testid="security-key-second-touch-retry" @click="answerSecondTouch(true)">
                {{ $t('Opnieuw aanraken') }}
            </STButton>
            <STButton v-if="secondTouch === 'failed'" variant="text" width="full" data-testid="security-key-second-touch-cancel" @click="answerSecondTouch(false)">
                {{ $t('Annuleren') }}
            </STButton>
        </STSection>
        <STSection v-else>
            <STButton v-if="twoFactorRequired && twoFactorEnabled" variant="text" icon="lock" data-testid="open-mfa-settings" @click="openTwoFactorSettings">
                {{ $t('Tweestapsverificatie instellen') }}
            </STButton>

            <STInputBox v-slot="{ id, describedBy }" :title="$t('Naam')" error-fields="name" width="full">
                <STInput :id="id" v-model="name" :placeholder="$t('Bv. Hardware key secretariaat')" :aria-describedby="describedBy" :disabled="loading" autocomplete="off" data-testid="security-key-name" @keydown.enter.prevent="add" />
            </STInputBox>
            <STButton variant="primary" width="full" icon="key" :loading="loading" data-testid="add-security-key-submit" @click="add">
                {{ $t('Sleutel toevoegen') }}
            </STButton>
        </STSection>
    </STView>
</template>

<script lang="ts" setup>
import { useDismiss, useShow } from '@stamhoofd/browser-navigation';
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { EncryptionKey } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSection from '@stamhoofd/ui/layout/STSection.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import { onBeforeUnmount, ref } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useContext } from '#hooks/useContext.ts';
import { useTwoFactorEnabled } from '#hooks/useTwoFactorEnabled.ts';
import STInputBox from '#inputs/STInputBox.vue';
import { registerSecurityKey } from './registerSecurityKey.ts';

const props = defineProps<{
    /** Called with the key the server stored, before this view closes. */
    onAdded: (key: EncryptionKey) => void | Promise<void>;
}>();

const MAX_NAME_LENGTH = 100;

const context = useContext();
const errors = useErrors();
const runFresh = useFreshAction();
const dismiss = useDismiss();
const show = useShow();
const twoFactorEnabled = useTwoFactorEnabled();

const name = ref('');
const loading = ref(false);

/**
 * Most keys need a second touch after the credential was created. Until it succeeds, the key is
 * not added.
 */
const secondTouch = ref<'none' | 'waiting' | 'failed'>('none');
let answer: ((retry: boolean) => void) | null = null;

function answerSecondTouch(retry: boolean) {
    answer?.(retry);
    answer = null;
}
onBeforeUnmount(() => answerSecondTouch(false));

/**
 * The server only lets an account with two-factor authentication change the security keys.
 */
const twoFactorRequired = ref(false);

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
    twoFactorRequired.value = false;

    try {
        const key = await registerSecurityKey({
            context: context.value,
            name: validateName(),
            runFresh,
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
        Toast.success($t('De beveiligingssleutel is toegevoegd.')).show();
        await dismiss({ force: true });
    } catch (error) {
        twoFactorRequired.value = (isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('two_factor_required');
        errors.handle({ error });
    } finally {
        loading.value = false;
        secondTouch.value = 'none';
    }
}

async function openTwoFactorSettings() {
    await show(AsyncComponent(() => import('#auth/MFASettingsView.vue'), {}));
}
</script>
