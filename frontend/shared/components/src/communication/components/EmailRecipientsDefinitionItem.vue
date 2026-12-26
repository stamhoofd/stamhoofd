<template>
    <STDefinitionListItem icon="group" :label="label" :description="loading ? null : description" :selectable="selectable" @click="emit('open')">
        <template v-if="loading || title" #default>
            <STSkeleton v-if="loading" />
            <span v-else :class="{ 'email-recipients-title': description, 'email-recipients-title-beside-menu': hasMenu && !selectable }"><span>
                <STThumbnailStack v-if="thumbnails.length" class="email-recipients-thumbnails">
                    <FilterOptionIcon v-for="(thumbnail, index) in thumbnails" :key="index" :option="thumbnail" />
                </STThumbnailStack>{{ title }}</span></span>
        </template>

        <template v-if="hasMenu" #suffix>
            <STButton variant="icon" size="tiny" icon="arrow-down-small" :label="$t('Toon alle {count}', { count: countObjects(objects) })" @click="showValuesMenu([objects], $event)" />
        </template>

        <template v-if="!loading && selection?.pills.length" #footer>
            <STFilterPillBar class="email-recipients-pills" readonly>
                <STFilterPillBarSection>
                    <UIFilterPill v-for="(pill, index) in selection.pills" :key="index" :class="{ 'email-recipients-above-row': pill.allValues }" :pill="pill" size="small" readonly expandable />
                </STFilterPillBarSection>
            </STFilterPillBar>
        </template>
    </STDefinitionListItem>
</template>

<script setup lang="ts">
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSkeleton from '@stamhoofd/ui/feedback/STSkeleton.vue';
import STFilterPillBar from '@stamhoofd/ui/inputs/STFilterPillBar.vue';
import STFilterPillBarSection from '@stamhoofd/ui/inputs/STFilterPillBarSection.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STThumbnailStack from '@stamhoofd/ui/typography/STThumbnailStack.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import FilterOptionIcon from '../../filters/components/FilterOptionIcon.vue';
import UIFilterPill from '../../filters/components/UIFilterPill.vue';
import { showValuesMenu } from '../../filters/showValuesMenu';
import type { EmailRecipientSelection } from '../emailRecipientPills';
import { countObjects, maxVisibleObjects } from '../recipientObjects';

/**
 * Who gets an email: the group, webshop or document they were selected in, who of them gets it, and the filters.
 */
const props = defineProps<{
    label: string;
    /** Null to only show the number of recipients. */
    selection: EmailRecipientSelection | null;
    /** The names in the summary are still loading. */
    loading: boolean;
    /** The number of recipients, or null when it is not known or shown in another row. */
    count: number | null;
    /** Opens the list of recipients. */
    selectable: boolean;
}>();

const emit = defineEmits<{
    open: [];
}>();

const objects = computed(() => props.selection?.summary.objects ?? []);
const hasMenu = computed(() => !props.loading && objects.value.length > maxVisibleObjects);
const thumbnails = computed(() => objects.value.slice(0, maxVisibleObjects).filter(object => object.image || object.initials || object.icon));
const countText = computed(() => {
    if (props.count === null) {
        return null;
    }
    return props.count === 1 ? $t('1 ontvanger') : $t('{count} ontvangers', { count: Formatter.integer(props.count) });
});
const title = computed(() => props.selection?.summary.title ?? countText.value);
const description = computed(() => props.selection ? [props.selection.summary.description, countText.value].filter(text => !!text).join('\n') : null);
</script>

<style lang="scss" scoped>
.email-recipients-title {
    // Unlike an inline-block, its baseline is that of the first line, which the label lines up with
    display: inline-flex;
    padding-bottom: 2px;
}

// Like the value of a selectable row
.email-recipients-title-beside-menu {
    max-width: calc(100% - 28px);
}

.email-recipients-thumbnails {
    // Centered on the capitals of the name, with space above the description. The name stays at the same height as in
    // the other rows.
    position: relative;
    top: 2px;
    margin: -1px 6px 4px 0;
}

.email-recipients-pills {
    margin: 10px 0 4px;
}

// The whole row opens the recipients, except for the pills with a menu
.email-recipients-above-row {
    position: relative;
    z-index: 1;
}
</style>
