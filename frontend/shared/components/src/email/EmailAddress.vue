<template>
    <span class="email-address">
        <STCopyable :value="email" show-icon>{{ email }}</STCopyable>
        <STButton v-if="emailWarningMessage && canManageEmailAddress" v-tooltip="emailWarningMessage" class="email-warning email-warning-button" variant="icon" size="tiny" icon="warning" :label="emailWarningMessage" @click="onClickEmail" />
        <STIcon v-else-if="emailWarningMessage" v-tooltip="emailWarningMessage" class="email-warning" name="warning" size="small" variant="warning" :label="emailWarningMessage" />
    </span>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { EmailInformation } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STCopyable from '@stamhoofd/ui/typography/STCopyable.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed } from 'vue';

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
@use '@stamhoofd/scss/base/variables' as *;

.email-address {
    display: flex;
    align-items: center;
    gap: 12px;
}

// At the end of the row, like the icon of an STDefinitionListItem with a problem
.email-warning {
    margin-left: auto;
}

// The same color as the icon for someone that cannot manage the address
.email-address > .email-warning-button {
    --color-icon: #{$color-warning};
    color: $color-warning;
}
</style>
