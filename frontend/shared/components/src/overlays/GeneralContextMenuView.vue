<template>
    <ContextMenuView v-bind="$attrs" ref="contextMenuView">
        <template v-for="(items, groupIndex) of menu.items" :key="groupIndex+'-group'">
            <ContextMenuLine v-if="groupIndex > 0" />
            <ContextMenuGroup>
                <ContextMenuItemView v-for="(item, index) of items" :key="index" v-tooltip="typeof item.disabled === 'string' ? item.disabled : undefined" :context-menu-view="(contextMenuView as any)" :class="{'disabled': !!item.disabled, 'with-description': !!item.description, 'with-image': !!item.image, destructive: item.destructive, selected: item.selected === true}" :child-context-menu="item.childMenu ? item.childMenu.getComponent() : undefined" :submenu-header="{ title: item.name, icon: item.icon }" @click="handleAction(item)">
                    <template v-if="item.selected !== null || item.icon !== null || item.visual !== null" #left>
                        <Checkbox v-if="item.selected !== null" :model-value="item.selected" :only-line="true" />
                        <FilterOptionIcon v-else-if="item.visual" :option="item.visual" />
                        <span v-else-if="item.icon" :class="'icon tiny '+item.icon" />
                    </template>

                    <p data-testid="context-menu-item-title">
                        {{ item.name }}
                    </p>
                    <p v-if="item.description" class="description">
                        {{ item.description }}
                    </p>

                    <template v-if="item.childMenu || item.image !== null || item.icon !== null || item.rightText !== null" #right>
                        <span v-if="item.childMenu" class="icon arrow-right-small" />
                        <STThumbnail v-else-if="item.image" :src="item.image" size="large" />
                        <span v-else class="style-context-menu-item-description">
                            {{ item.rightText }}
                        </span>
                    </template>
                </ContextMenuItemView>
            </ContextMenuGroup>
        </template>
    </ContextMenuView>
</template>

<script setup lang="ts">
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue';

import FilterOptionIcon from '../filters/components/FilterOptionIcon.vue';
import Checkbox from '../inputs/Checkbox.vue';
import type { ContextMenuItem, ContextMenuViewState } from './ContextMenuTypes';
import ContextMenuGroup from './ContextMenuGroup.vue';
import ContextMenuItemView from './ContextMenuItemView.vue';
import ContextMenuLine from './ContextMenuLine.vue';
import ContextMenuView from './ContextMenuView.vue';

const props = defineProps<{
    menu: ContextMenuViewState;
}>();

const contextMenuView = ref<InstanceType<typeof ContextMenuView> | null>(null);

function handleAction(item: ContextMenuItem) {
    if (!item.action || item.disabled) {
        return;
    }
    item.action.call(item);
}

function pop(popParents = false, goesBack = false) {
    return contextMenuView.value?.pop(popParents, goesBack);
}

function addFocusClass() {
    const target = props.menu.focusElement;
    if (target) {
        target.classList.add('open-context-menu');
    }
}

function removeFocusClass() {
    const target = props.menu.focusElement;
    if (target) {
        target.classList.remove('open-context-menu');
    }
}

onMounted(() => {
    addFocusClass();
});
onActivated(() => {
    addFocusClass();
});
onDeactivated(() => {
    removeFocusClass();
});
onBeforeUnmount(() => {
    removeFocusClass();
});

defineExpose({ pop });
</script>
