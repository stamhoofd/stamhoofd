<template>
    <STNavigationBar>
        <template v-if="$slots.left" #left>
            <slot name="left" />
        </template>

        <!-- No component of their own around the buttons: STNavigationBar groups the buttons it finds here on iOS -->
        <template v-if="$slots.right || $slots.end || showActions" #right>
            <slot name="right" />
            <template v-if="showActions">
                <LoadingButton v-for="item of icons" :key="item.name" :loading="item.loading ?? false">
                    <button v-tooltip="item.name" type="button" :class="'button icon ' + item.icon" :aria-label="item.name" :data-testid="item.testId" @click="item.action($event.currentTarget as HTMLElement)" />
                </LoadingButton>
                <button v-if="menu.length" v-tooltip="$t('%GZ')" type="button" class="button icon more" :aria-label="$t('%GZ')" data-testid="view-actions-more" @click="showMenu" />
            </template>
            <slot name="end" />
        </template>
        <slot />
    </STNavigationBar>
</template>

<script lang="ts" setup>
import STNavigationBar from '@stamhoofd/ui/navigation/STNavigationBar.vue';
import { computed } from 'vue';
import LoadingButton from './LoadingButton.vue';
import type { SecondaryViewAction } from './viewActions.ts';
import { showViewActionsMenu, useViewActions } from './viewActions.ts';

/** An STNavigationBar with the actions of a view. Its props are those of STNavigationBar. */
const props = withDefaults(defineProps<{
    actions?: SecondaryViewAction[];
    /** The view also has a ViewActionsToolbar, which shows the actions unless there is only a menu */
    hasToolbar?: boolean;
}>(), {
    actions: () => [],
    hasToolbar: false,
});

defineSlots<{
    left?(): any;
    /** Buttons in front of the actions */
    right?(): any;
    /** Buttons after the actions, such as the save button */
    end?(): any;
    default?(): any;
}>();

const { icons, menu, inToolbar } = useViewActions(() => props.actions, () => props.hasToolbar);
const showActions = computed(() => !inToolbar.value && (icons.value.length > 0 || menu.value.length > 0));

async function showMenu(event: MouseEvent) {
    await showViewActionsMenu(menu.value, event, { xPlacement: 'left', yPlacement: 'bottom' });
}
</script>
