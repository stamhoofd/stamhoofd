<template>
    <figure class="context-logo">
        <OrganizationThumbnail v-if="organization" :organization="organization" />
        <img v-else-if="app === 'admin'" src="@stamhoofd/assets/images/illustrations/laptop-key.svg" class="illustration">
        <PlatformThumbnail v-else />
    </figure>
</template>

<script setup lang="ts">
import type { AppType, Organization } from '@stamhoofd/structures';
import OrganizationThumbnail from '../thumbnails/OrganizationThumbnail.vue';
import PlatformThumbnail from '../thumbnails/PlatformThumbnail.vue';

defineProps<{
    organization: Organization | undefined | null;
    app: AppType | 'auto';
}>();

</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.context-logo {
    width: var(--block-width, 40px);
    height: var(--block-width, 40px);
    border-radius: $border-radius;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;

    > .stamhoofd-logo-container.small {
        display: block;

        > .stamhoofd-logo:last-child {
            display: block;
        }
    }

    img.illustration {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
}

</style>
