<template>
    <STThumbnail v-if="logo" :src="logo.getPathForSize(36, 36)" :src-dark="logoDark?.getPathForSize(36, 36)" fit="full" radius="fixed" icon="group" size="large" />
    <Logo v-else class="small" />
</template>

<script lang="ts" setup>
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { usePlatform } from '../hooks/usePlatform.ts';
import Logo from '../icons/Logo.vue';

const props = defineProps<{
    /** Shows the logo of the organization behind the platform, if it has a separate one, e.g. as the sender of an email. */
    asOrganization?: boolean;
}>();

const platform = usePlatform();
const config = computed(() => platform.value.config);
const logo = computed(() => (props.asOrganization ? config.value.organizationLogo : null) ?? config.value.squareLogo ?? config.value.horizontalLogo);
const logoDark = computed(() => (props.asOrganization ? config.value.organizationLogoDark : null) ?? config.value.squareLogoDark ?? config.value.horizontalLogoDark);
</script>
