<template>
    <SaveView :title="$t('%Zu2')" :loading="saving" data-testid="mailchimp-api-key-view" :action="{ type: 'action', text: $t('%Zve') }" @save="save">
        <h1>{{ $t('%Zwu') }}</h1>
        <p>{{ $t('%Zvz') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <PasswordInput
            v-model="apiKey"
            error-fields="apiKey"
            :error-box="errors.errorBox"
            :title="$t('%Zu2')"
            :placeholder="settings ? $t('%ZwD') : $t('%ZuL')"
            autocomplete="off"
            trimmed
            :show-text="$t('%Zwy')"
            :hide-text="$t('%1Ys')"
        />
    </SaveView>
</template>

<script lang="ts" setup>
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { MailchimpConnectRequest } from '@stamhoofd/structures/mailchimp/MailchimpConnectRequest.js';
import { MailchimpSettings } from '@stamhoofd/structures/mailchimp/MailchimpSettings.js';
import { ref } from 'vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useContext } from '#hooks/useContext.ts';
import PasswordInput from '#inputs/PasswordInput.vue';
import SaveView from '#navigation/SaveView.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useMailchimpSettings } from './useMailchimp.ts';

const pop = usePop();
const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const { settings, setSettings } = useMailchimpSettings();

const apiKey = ref('');
const saving = ref(false);

async function save() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    if (!apiKey.value.trim()) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            message: 'API key is required',
            human: $t('%Zvk'),
            field: 'apiKey',
        }));
        return;
    }

    saving.value = true;
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/mailchimp/connect',
            body: MailchimpConnectRequest.create({ apiKey: apiKey.value.trim() }),
            decoder: MailchimpSettings as Decoder<MailchimpSettings>,
            owner,
            shouldRetry: false,
        });
        setSettings(response.data);
        Toast.success($t('%ZvX')).show();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    saving.value = false;
}
</script>
