<template>
    <div class="st-view">
        <STNavigationBar :title="title">
            <template #right>
                <button v-if="showBackForward" type="button" class="button icon arrow-up" :disabled="!hasPrevious" v-tooltip="$t('%1O5')" @click="goBack" />
                <button v-if="showBackForward" type="button" class="button icon arrow-down" :disabled="!hasNext" v-tooltip="$t('%19q')" @click="goForward" />
            </template>
        </STNavigationBar>

        <main>
            <STTitle size="large">
                {{ title }}
                <template #suffix>
                    <STTag :label="statusLabel" :icon="statusVisual.icon" :variant="statusVisual.variant" />
                </template>
            </STTitle>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem icon="clock" :label="$t('%1JJ')" :value="formatDate(props.webshopWithOrganization.webshop.createdAt)" />
                <STDefinitionListItem icon="company" :label="$t('%1PI')" :value="props.webshopWithOrganization.organization.name" />
                <STDefinitionListItem icon="label" :label="$t('%1LP')" :value="typeLabel" />
                <STDefinitionListItem icon="basket" :label="$t('%1JX')" :value="props.webshopWithOrganization.orderCount?.toString()" />
            </STDefinitionList>

            <hr>
            <h2>{{ $t('%16X') }}</h2>

            <STList>
                <STListItem
                    :selectable="true"
                    element-name="a"
                    :href="dashboardUrl"
                    :target="$isMobile ? undefined : '_blank'"
                >
                    <template #left>
                        <STThumbnail size="large" icon="settings" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1PJ') }}
                    </h3>
                    <p class="style-description">
                        {{ isArchived ? $t('%1O3') : $t('%1P5') }}
                    </p>
                    <template #right>
                        <span class="icon external gray" />
                    </template>
                </STListItem>

                <STListItem
                    v-if="!isArchived"
                    :selectable="true"
                    element-name="a"
                    :href="webshopUrl"
                    :target="$isMobile ? undefined : '_blank'"
                >
                    <template #left>
                        <STThumbnail size="large" icon="link" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1Pf') }}
                    </h3>
                    <p class="style-description">
                        {{ $t('%1PY') }}
                    </p>
                    <template #right>
                        <span class="icon external gray" />
                    </template>
                </STListItem>
            </STList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import type { WebshopWithOrganization } from '@stamhoofd/structures';
import { WebshopStatus, getWebshopStatusName, getWebshopTypeName } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';

const props = defineProps<{
    webshopWithOrganization: WebshopWithOrganization;
    getNext: ((current: WebshopWithOrganization) => WebshopWithOrganization | null) | null;
    getPrevious: ((current: WebshopWithOrganization) => WebshopWithOrganization | null) | null;
}>();

const { goBack, goForward, hasNext, hasPrevious, showBackForward } = useBackForward('webshopWithOrganization', props);

const title = computed(() => props.webshopWithOrganization.webshop.meta.name);

const typeLabel = computed(() => getWebshopTypeName(props.webshopWithOrganization.webshop.meta.type));

const statusLabel = computed(() => getWebshopStatusName(props.webshopWithOrganization.webshop.meta.status));

const statusVisuals: Record<WebshopStatus, { icon: string; variant?: IconVariant }> = {
    [WebshopStatus.Open]: { icon: 'success', variant: 'success' },
    [WebshopStatus.Closed]: { icon: 'disabled', variant: 'error' },
    [WebshopStatus.Archived]: { icon: 'archive' },
};
const statusVisual = computed(() => statusVisuals[props.webshopWithOrganization.webshop.meta.status]);

const isArchived = computed(() => props.webshopWithOrganization.webshop.meta.status === WebshopStatus.Archived);

const dashboardUrl = computed(() => props.webshopWithOrganization.dashboardUrl);

const webshopUrl = computed(() => props.webshopWithOrganization.url);
</script>
