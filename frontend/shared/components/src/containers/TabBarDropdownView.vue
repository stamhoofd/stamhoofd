<template>
    <nav class="st-view" :style="bottomSheetStyle">
        <!-- Swiping a bottom sheet away or tapping next to it closes it, so no close button there -->
        <STNavigationBar v-if="!popup" :title="group.name" :disable-dismiss="!!bottomSheet" />

        <main>
            <h1 v-if="!popup">
                {{ group.name }}
            </h1>
            <STList>
                <STListItem v-for="(item, index) in group.items" :key="index" data-testid="tab-dropdown-item" :data-tab-id="item.id" :selectable="true" element-name="button" class="left-center" :class="{ selected: item.isSelected(selectedItem) }" @click="selectTab(item)">
                    <template #left>
                        <span :class="'icon small '+item.icon" />
                    </template>
                    <span>{{ item.name }}</span>
                    <template #right>
                        <span v-if="unref(item.badge)" class="style-bubble">{{ unref(item.badge) }}</span>
                        <span v-if="item.isGroup" class="icon arrow-down-small gray" />
                    </template>
                </STListItem>
            </STList>
        </main>
    </nav>
</template>

<script setup lang="ts">
import { useDismiss, usePopup } from '@stamhoofd/browser-navigation';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import type { ComponentPublicInstance } from 'vue';
import { getCurrentInstance, unref } from 'vue';

import type { TabBarItem, TabBarItemGroup } from './TabBarItem';

const props = defineProps<{
    group: TabBarItemGroup;
    selectedItem: TabBarItem | null;
    selectItem: (item: TabBarItem) => void;
}>();

const dismiss = useDismiss();
const popup = usePopup();
const bottomSheet = useBottomSheet();
const bottomSheetStyle = useBottomSheetViewStyle();
const instance = getCurrentInstance();

const selectTab = async (item: TabBarItem) => {
    if (item.action) {
        await item.action.call(instance!.proxy as ComponentPublicInstance);
        await dismiss({ force: true });
        return;
    }
    await dismiss({ force: true });
    props.selectItem(item);
};
</script>
