<template>
    <div class="segmented-view">
        <!-- The v-if="root" fixes animation on initial load, so there is no animation for the first selected tab -->
        <SegmentedControl v-if="root && (segmentedControlItems.length > 1 || (segmentedControlItems.length === 1 && segmentedControlItem !== segmentedControlItems[0]))" v-model="segmentedControlItem" :items="segmentedControlItems" :labels="segmentedControlLabels" />
        <div class="content">
            <FramedComponent v-if="root" :key="root.key" :root="root" v-bind="$attrs" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { ComponentWithProperties, ReactiveUrl } from '@stamhoofd/browser-navigation';
import { defineRoutes, FramedComponent, HistoryManager, useCurrentComponent, useUrl } from '@stamhoofd/browser-navigation';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, markRaw, onBeforeUnmount, ref, toRaw, unref } from 'vue';
import SegmentedControl from '#inputs/SegmentedControl.vue';

type Item = { name: string; component: ComponentWithProperties };

const props = withDefaults(defineProps<{
    tabs: Item[];
    initialTab?: number | null;
}>(), {
    initialTab: null,
});

defineOptions({
    name: $t('%2M'),
});
const emit = defineEmits<{ (e: 'change', item: Item): void }>();

const selectedItem: Ref<Item | null> = ref(null) as any as Ref<Item | null>; // TypeScript is unpacking the TabBarItem to {...} for some reason

// Root is stored separately because we can also navigate to non-tabs
const root: Ref<ComponentWithProperties | null> = ref(null) as any as Ref<ComponentWithProperties | null>;

const urlHelpers = useUrl();
const currentComponent = useCurrentComponent();

const segmentedControlItems = computed(() => {
    return props.tabs.map((_, i) => i);
});

const segmentedControlLabels = computed(() => {
    return props.tabs.map(t => t.name);
});

const segmentedControlItem = computed({
    get: () => {
        return props.tabs.findIndex(t => toRaw(t) === toRaw(selectedItem.value));
    },
    set: (index: number) => {
        const item = props.tabs[index];
        if (!item) {
            return;
        }
        selectItem(item).catch(reportCaughtException('browser.components.segmented_view'));
    },
});

defineRoutes(props.tabs.map((tab, index) => {
    const name = unref(tab.name);
    return {
        name,
        url: Formatter.slug(name),
        isDefault: index === props.initialTab || props.initialTab === null
            ? {}
            : undefined,
        handler: async (options) => {
            if (options.checkRoutes) {
                tab.component.setCheckRoutes();
            }
            await selectItem(tab, options.adjustHistory);
        },
    };
}));

const shouldNavigateAway = async () => {
    const old = root.value;
    if (old) {
        return await old.shouldNavigateAway();
    }
    return true;
};

async function selectItem(item: Item, appendHistory: boolean = true) {
    if (item === selectedItem.value) {
        // Try to scroll this item to the top
        return;
    }

    if (!await shouldNavigateAway()) {
        return;
    }

    const old = selectedItem.value;

    // Reset component
    item.component = new ComponentWithProperties(item.component.component, item.component.properties);

    if (currentComponent) {
        item.component.inheritFromDisplayer(currentComponent);
    }

    // Set url namespace of the tab
    const tabUrl = Formatter.slug(unref(item.name));
    item.component.provide.reactive_navigation_url = computed(() => urlHelpers.extendUrl(new ReactiveUrl({ url: tabUrl })));

    if (appendHistory) {
        HistoryManager.pushState(null, old
            ? async () => {
                await selectItem(old, false);
            }
            : null, { adjustHistory: true });
    }
    item.component.assignHistoryIndex();

    // Switch
    selectedItem.value = item;
    root.value = item.component;
    emit('change', item);
}

onBeforeUnmount(() => {
    // Prevent memory issues by removing all references and destroying kept alive components
    for (const { component } of props.tabs) {
        // Destroy them one by one
        if (component.isKeptAlive && component.vnode) {
            component.destroy(component.vnode);
        }
    }
});

const returnToHistoryIndex = () => {
    return root.value?.returnToHistoryIndex();
};

defineExpose({
    returnToHistoryIndex,
    shouldNavigateAway,
});

</script>

<style lang="scss">
.segmented-view > .content {
    position: relative;
}
</style>
