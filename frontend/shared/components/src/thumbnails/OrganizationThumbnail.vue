<template>
    <STThumbnail
        :src="logo?.getPathForSize(36, 36)"
        fit="full"
        radius="fixed"
        :initials="Formatter.firstLetters(organization.name, 3)"
        initials-size="small"
        :color="organization.meta.color"
        icon="group"
        size="large"
    />
</template>

<script lang="ts" setup>
import type { BaseOrganization } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

const props = defineProps<{
    organization: BaseOrganization;
}>();

const logo = computed(() => props.organization.meta.squareLogo);
</script>
