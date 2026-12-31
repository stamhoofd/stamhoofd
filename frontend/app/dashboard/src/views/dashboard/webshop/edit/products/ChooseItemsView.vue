<template>
    <SaveView :title="title" :disabled="!hasChanges" @save="save">
        <STTitle :level="1">
            {{ title }}
        </STTitle>
        <p>{{ description }}</p>

        <STList>
            <STCheckboxListItem
                v-for="item of items"
                :key="item.id"
                data-testid="choose-item"
                :title="item.name"
                :description="item.description"
                :model-value="selectedIds.has(item.id)"
                @update:model-value="setSelected(item.id, $event)"
            />
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';

/**
 * Choose any number of items, e.g. the products that can't be combined with a product
 */
const props = defineProps<{
    title: string;
    description: string;
    items: { id: string; name: string; description?: string }[];
    initialIds: string[];
    saveHandler: (ids: string[]) => void;
}>();

const pop = usePop();

const selectedIds = ref(new Set(props.initialIds));
const hasChanges = computed(() => props.items.some(item => selectedIds.value.has(item.id) !== props.initialIds.includes(item.id)));

function setSelected(id: string, selected: boolean) {
    if (selected) {
        selectedIds.value.add(id);
    } else {
        selectedIds.value.delete(id);
    }
}

function save() {
    // Drops the ids of items that no longer exist
    props.saveHandler(props.items.map(item => item.id).filter(id => selectedIds.value.has(id)));
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

defineExpose({ shouldNavigateAway });
</script>
