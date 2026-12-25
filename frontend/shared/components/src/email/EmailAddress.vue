<template>
    <span class="email-address">
        <STButton v-if="emailWarningMessage && canManageEmailAddress" v-tooltip="emailWarningMessage" variant="icon" size="tiny" icon="warning" :label="emailWarningMessage" @click="onClickEmail" />
        <STIcon v-else-if="emailWarningMessage" v-tooltip="emailWarningMessage" name="warning" size="small" variant="warning" :label="emailWarningMessage" />
        <Copyable :value="email" show-icon>{{ email }}</Copyable>
    </span>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { EmailInformation } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed } from 'vue';
import Copyable from '#typography/Copyable.vue';

import { useEmailInformation } from '../hooks/useEmailInformation';
import { useEmailWarning } from '../hooks/useEmailWarning';
import { useAuth } from '../hooks/useAuth';

const props = defineProps<{
    email: string | null;
}>();
const auth = useAuth();
const present = usePresent();

const email = computed(() => props.email);
const canManageEmailAddress = computed(() => auth.hasFullAccess() || auth.hasPlatformFullAccess());
const emailInformation = useEmailInformation(email);
const emailWarningMessage = useEmailWarning(emailInformation);

function onClickEmail() {
    if (canManageEmailAddress.value && emailInformation.value) {
        presentEmailInformation(emailInformation.value).catch(reportCaughtException('browser.components.email_address'));
    }
}

async function presentEmailInformation(emailInformation: EmailInformation) {
    const component = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./EmailAddressInformationView.vue'), {
            emailInformation,
        }),
    });

    await present({
        components: [component],
        modalDisplayStyle: 'popup',
    });
}

</script>

<style lang="scss" scoped>
.email-address {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    overflow-wrap: anywhere;
}
</style>
