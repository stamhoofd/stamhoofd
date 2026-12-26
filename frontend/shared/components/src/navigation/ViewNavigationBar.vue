<template>
    <STNavigationBar>
        <template v-if="$slots.left" #left>
            <slot name="left" />
        </template>

        <!-- No component of their own around the buttons: STNavigationBar groups the buttons it finds here on iOS -->
        <template v-if="$slots.right || $slots.end || icons.length || menu.length" #right>
            <slot name="right" />
            <LoadingButton v-for="item of icons" :key="item.name" :loading="item.loading ?? false">
                <button v-tooltip="item.name" type="button" :class="'button icon ' + item.icon" :aria-label="item.name" :data-testid="item.testId" @click="item.action($event.currentTarget as HTMLElement)" />
            </LoadingButton>
            <button v-if="menu.length" v-tooltip="$t('%GZ')" type="button" class="button icon more" :aria-label="$t('%GZ')" data-testid="view-actions-more" @click="showViewActionsMenu(menu, $event)" />
            <slot name="end" />
        </template>
        <slot />
    </STNavigationBar>
</template>

<script lang="ts" setup>
import STNavigationBar from '@stamhoofd/ui/navigation/STNavigationBar.vue';
import LoadingButton from './LoadingButton.vue';
import type { SecondaryViewAction } from './viewActions.ts';
import { showViewActionsMenu, useViewActions } from './viewActions.ts';

/** An STNavigationBar with the actions of a view, except the main button: that is in the ViewActionsToolbar. Its props are those of STNavigationBar. */
const props = withDefaults(defineProps<{
    actions?: SecondaryViewAction[];
}>(), {
    actions: () => [],
});

defineSlots<{
    left?(): any;
    /** Buttons in front of the actions */
    right?(): any;
    /** Buttons after the actions, such as the save button */
    end?(): any;
    default?(): any;
}>();

const { icons, menu } = useViewActions(() => props.actions);
</script>
