<template>
    <LoadingViewTransition :loading="loadingView" :error-box="errorBox">
        <form class="st-view" :class="{'save-view-photo': backgroundPhoto, 'save-view-fill': fill, 'save-view-hide-bars': hideBars}" data-testid="save-view" v-bind="$attrs" novalidate @submit.prevent="save">
            <div v-if="backgroundPhoto" class="save-view-background" aria-hidden="true">
                <img :src="backgroundPhoto" alt="">
            </div>
            <ViewNavigationBar :title="title instanceof TranslatedString ? title.toString() : title" :actions="actions" :show-title="showTitle" :disable-pop="true" :disable-dismiss="true">
                <template v-if="canGoBack || closeOnLeft" #left>
                    <BackButton v-if="canGoBack" @click="back ? back() : pop()" />
                    <button v-else class="button icon close" type="button" :aria-label="$t('%9b')" data-testid="close-button" @click="canDismiss ? dismiss() : pop()" />
                </template>

                <template #right>
                    <!-- Also in a small window, where the buttons slot moves to the toolbar at the bottom -->
                    <slot name="navigation-buttons" />
                    <slot v-if="!inNavigationBar" name="buttons" />
                    <LoadingButton v-if="canDelete" :loading="deleting">
                        <button v-tooltip="$t('%CJ')" class="button icon trash" type="button" :disabled="deleting" @click="$emit('delete')" />
                    </LoadingButton>
                </template>
                <template #end>
                    <STViewActionButton v-if="inNavigationBar" ref="actionButton" :action="action" placement="navigation-bar" :loading="loading" :disabled="disabled" data-testid="save-button" />
                    <button v-else-if="canDismiss && !closeOnLeft && !isStep && barStyle !== 'android'" class="button icon close" type="button" data-testid="close-button" @click="dismiss()" />
                </template>
                <slot name="fixed" />
            </ViewNavigationBar>
            <main :class="mainClass">
                <slot />
                <SaveViewToolbar v-if="hasToolbar && behindKeyboard" ref="toolbar" :behind-keyboard="true" v-bind="toolbarProps" @cancel="pop()">
                    <template #left>
                        <slot name="left" />
                    </template>
                    <template v-if="$slots.toolbar" #toolbar>
                        <slot name="toolbar" />
                    </template>
                </SaveViewToolbar>
            </main>
            <SaveViewToolbar v-if="hasToolbar && !behindKeyboard" ref="toolbar" v-bind="toolbarProps" @cancel="pop()">
                <template #left>
                    <slot name="left" />
                </template>
                <template v-if="$slots.toolbar" #toolbar>
                    <slot name="toolbar" />
                </template>
            </SaveViewToolbar>
            <STButtonToolbar v-else-if="!hideToolbar && !hasToolbar && (!!$slots.buttons || !!$slots.toolbar)" class="sticky">
                <slot name="buttons" />
                <slot name="toolbar" />
            </STButtonToolbar>
        </form>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { useKeyDown } from '#hooks/useKeyDown.ts';
import { useCanDismiss, useCanPop, useDismiss, usePop } from '@stamhoofd/browser-navigation';
import { TranslatedString } from '@stamhoofd/structures';
import STViewActionButton from '@stamhoofd/ui/actions/STViewActionButton.vue';
import { getViewActionPlacement, isDestructiveViewAction } from '@stamhoofd/ui/actions/viewAction';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer';
import { useNavigationBarStyle } from '@stamhoofd/ui/navigation/navigationBarStyle';
import { useIsMobile, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, getCurrentInstance, onBeforeUpdate, ref, useTemplateRef } from 'vue';
import LoadingViewTransition from '../containers/LoadingViewTransition.vue';
import { defineEditorContext } from '../inputs/hooks/useEditorContext';
import BackButton from './BackButton.vue';
import LoadingButton from './LoadingButton.vue';
import STButtonToolbar from './STButtonToolbar.vue';
import SaveViewToolbar from './SaveViewToolbar.vue';
import ViewNavigationBar from './ViewNavigationBar.vue';
import type { SaveViewProps } from './SaveViewProps';
import { SaveViewDefaults } from './SaveViewProps';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(
    defineProps<SaveViewProps>(),
    SaveViewDefaults,
);

const instance = getCurrentInstance();

/** Whether the view listens to `delete`. Listeners are not reactive, so this is read again on every update. */
const canDelete = ref(hasDeleteListener());
onBeforeUpdate(() => {
    canDelete.value = hasDeleteListener();
});

function hasDeleteListener() {
    return !!instance?.vnode.props?.onDelete;
}

const barStyle = useNavigationBarStyle();
const isPhone = useIsPhone();
const isMobile = useIsMobile();
const compact = isMobile || isPhone;
const inNavigationBar = computed(() => getViewActionPlacement(props.action, compact) === 'navigation-bar');
const actionButton = useTemplateRef<InstanceType<typeof STViewActionButton>>('actionButton');
const toolbar = useTemplateRef<InstanceType<typeof SaveViewToolbar>>('toolbar');
const hasToolbar = computed(() => !props.hideToolbar && !inNavigationBar.value);

const canDismiss = useCanDismiss();
const canPop = useCanPop();
const canGoBack = computed(() => !!props.back || canPop.value);
const isStep = computed(() => props.action.type === 'next' || props.action.type === 'finish');
const hasTouchKeyboard = useCoarsePointer();
// Leaves the little room above the keyboard to the form of a step
const behindKeyboard = computed(() => isStep.value && hasTouchKeyboard.value);
// Android always has it on the left, and only shows the back button when there is one, like STNavigationBar. The steps of a
// flow do the same on every platform: only the first step can be closed. On iOS it also moves to the left when the main
// button is on the right.
const closeOnLeft = computed(() => !canGoBack.value && (inNavigationBar.value || (canDismiss.value && (barStyle === 'android' || isStep.value))));
const dismiss = useDismiss();
const pop = usePop();
const emit = defineEmits(['save', 'delete']);
const showCancel = computed(() => !compact && isDestructiveViewAction(props.action) && (canPop.value || canDismiss.value) && props.cancelText !== null);
const toolbarProps = computed(() => ({ action: props.action, showCancel: showCancel.value, cancelText: props.cancelText, loading: props.loading, disabled: props.disabled }));
defineEditorContext();

// CMD + S = Save
useKeyDown((key, modifiers) => {
    if (key === 's' && (modifiers.ctrl || modifiers.meta)) {
        void saveWithShortcut();
        return true;
    }
    return false;
});

function save() {
    emit('save');
}

async function saveWithShortcut() {
    // An input can correct or reject its value when it loses focus, which also happens with a click on the save button
    if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement) {
        document.activeElement.blur();
        // Wait until the views have the new value: a date input only sets it a tick after it lost the focus
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    // The button also waits for the delay of a destructive action
    if (!(actionButton.value?.isDisabled ?? toolbar.value?.isDisabled ?? props.disabled)) {
        save();
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

form.st-view.save-view-photo {
    @include dark-modus;
    // Behind the photo, which can be transparent
    background: black;
    // The bars are see-through, without a line between the photo and the toolbar
    --color-current-background: transparent;
    // Buttons under the pointer: the popup around the view sets the colors of the light theme
    --color-current-background-shade: rgba(255, 255, 255, 0.12);
    --color-current-background-shade-darker: rgba(255, 255, 255, 0.2);
    // The save button: visible on every photo, in the yellow of the photo variant of STButton
    --color-primary: #ffd60a;
    --color-primary-contrast: #1a1a1a;
    // Icons and disabled buttons: see-through white instead of gray
    --color-background-shade: rgba(255, 255, 255, 0.15);
    --color-gray-1: rgba(255, 255, 255, 0.4);
    --color-gray-2: rgba(255, 255, 255, 0.4);
    --color-gray-3: rgba(255, 255, 255, 0.15);
    --color-gray-4: rgba(255, 255, 255, 0.9);
    --st-view-toolbar-border-color: transparent;
    --st-view-toolbar-border-animation: none;
    color: $color-dark;
}

// Not positioned itself: st-view.scss makes every child static, so the photo is positioned in the view
.save-view-background {
    > img {
        // Larger than the view: a blur fades out at the edges, over three times its radius
        position: absolute;
        left: -120px;
        top: -120px;
        width: calc(100% + 240px);
        height: calc(100% + 240px);
        max-width: none;
        object-fit: cover;
        // Dark enough for white text on a white photo
        filter: blur(40px) saturate(1.4) brightness(0.4);
    }
}

// The content may continue behind the bars, up to the edges of the view
form.st-view.save-view-fill {
    overflow: clip;
}

// The element makes it more specific than the padding of st-view.scss
form.st-view.save-view-fill > main {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: var(--st-navigation-bar-correction, 0px) var(--st-safe-area-right, 0px) var(--st-safe-area-bottom, 0px) var(--st-safe-area-left, 0px);
    overflow: visible;
    // Scrollbars that take up space, such as on Windows, would leave an empty strip on the right
    scrollbar-gutter: auto;
}

.save-view-fill {
    > .st-navigation-bar-container,
    > .st-toolbar {
        transition: opacity 0.2s;
    }

    &.save-view-hide-bars {
        > .st-navigation-bar-container,
        > .st-toolbar {
            opacity: 0;
            pointer-events: none;
        }
    }
}
</style>
