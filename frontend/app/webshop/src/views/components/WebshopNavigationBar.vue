<template>
    <STNavigationBar :large="true" :left-logo="true" :disable-pop="disablePop" :left-hidden-overflow="!!webshop">
        <template #left>
            <OrganizationLogo :organization="organization" :webshop="webshop" />
        </template>

        <template #right>
            <button v-if="isLoggedIn" type="button" class="button text limit-space" @click="switchAccount">
                <span class="icon user" />
                <span>{{ userName }}</span>
            </button>
            <a v-else-if="showWebsite && organization.website" class="button text limit-space" :href="organization.website" target="_blank" data-testid="website-link" rel="nofollow noreferrer noopener">
                <span class="icon external" />
                <span>{{ $t('%Xf') }}</span>
            </a>
            <slot name="right" />
        </template>
    </STNavigationBar>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import OrganizationLogo from '@stamhoofd/components/context/OrganizationLogo.vue';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { LoginProviderType } from '@stamhoofd/structures';
import { computed } from 'vue';

import { useWebshopManager } from '../../composables/useWebshopManager';

withDefaults(defineProps<{
    disablePop?: boolean;
    showWebsite?: boolean;
}>(), {
    disablePop: false,
    showWebsite: true,
});

const context = useContext();
const webshopManager = useWebshopManager();
const organization = computed(() => webshopManager.organization);
const webshop = computed(() => webshopManager.webshop);
const isLoggedIn = computed(() => context.value.isComplete() ?? false);
const userName = computed(() => context.value.user?.firstName ?? '');

function switchAccount() {
    // Do a silent logout
    context.value.removeFromStorage();

    // Redirect to login
    context.value.startSSO({
        webshopId: webshop.value.id,
        prompt: 'select_account',
        providerType: LoginProviderType.SSO,
    }).catch(reportCaughtException('browser.webshop.webshop_navigation_bar'));
}
</script>

<style lang="scss" scoped>
:deep(.st-navigation-bar .header .left) {
    overflow: hidden;
}
</style>
