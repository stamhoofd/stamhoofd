<template>
    <STTableRowTitle :title="organization.name" :suffix="fields.uri">
        <template #left>
            <STThumbnail
                size="large"
                :src="organization.meta.squareLogo?.getPathForSize(36, 36) ?? undefined"
                :initials="initials?.letters"
                :color="initials?.color"
                icon="group"
            />
        </template>
    </STTableRowTitle>
    <STSecondaryText v-if="fields.location" :label="fields.location" />
    <STTableRowFooter v-if="fields.tags.length">
        <STTag v-for="tag in fields.tags" :key="tag.id" :icon="tag.icon" :variant="tag.variant" :label="tag.label" />
    </STTableRowFooter>
</template>

<script lang="ts" setup>
import type { Organization } from '@stamhoofd/structures';
import STTableRowFooter from '@stamhoofd/ui/layout/STTableRowFooter.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import type { Column } from '#tables/classes/Column';
import { getOrganizationInitials } from '#thumbnails/thumbnailInitials';

const props = defineProps<{
    organization: Organization;
    columns: readonly Column<Organization, any>[];
}>();

const initials = computed(() => getOrganizationInitials(props.organization));
const fields = computed(() => {
    const { organization, columns } = props;
    const tags: { id: string; icon: string; label: string; variant?: IconVariant }[] = [];
    let uri = '';
    const location: string[] = [];
    for (const column of columns) {
        const id = column.id;
        const label = column.getFormattedValue(organization).trim();
        if (!label) {
            continue;
        }
        if (id === 'uriPadded') {
            uri = label;
        } else if (id === 'city' || id === 'country') {
            location.push(label);
        } else if (id === 'status') {
            tags.push({ id, label, icon: organization.active ? 'success' : 'canceled', variant: organization.active ? 'success' : 'error' });
        } else if (column.getStyleFor(organization) !== 'gray') {
            tags.push({ id, icon: column.icon ?? 'label', label: column.name + ': ' + label });
        }
    }
    return { uri, location: location.join(', '), tags };
});
</script>
