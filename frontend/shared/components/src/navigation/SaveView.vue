<template>
    <LoadingViewTransition :loading="loadingView" :error-box="errorBox">
        <form class="st-view" :class="{'save-view-photo': backgroundPhoto, 'save-view-fill': fill, 'save-view-hide-bars': hideBars}" data-testid="save-view" v-bind="$attrs" novalidate @submit.prevent="$emit('save')">
            <div v-if="backgroundPhoto" class="save-view-background" aria-hidden="true">
                <img :src="backgroundPhoto" alt="">
            </div>
            <STNavigationBar :title="title instanceof TranslatedString ? title.toString() : title" :show-title="showTitle" :disable-pop="true" :disable-dismiss="true">
                <template v-if="canPop || closeOnLeft" #left>
                    <BackButton v-if="canPop" @click="pop()" />
                    <button v-else class="button icon close" type="button" :aria-label="$t('%9b')" @click="pop()" />
                </template>

                <template #right>
                    <!-- Also in a small window, where the buttons slot moves to the toolbar at the bottom -->
                    <slot name="navigation-buttons" />
                    <slot v-if="!inNavigationBar" name="buttons" />
                    <LoadingButton v-if="canDelete" :loading="deleting">
                        <button v-tooltip="$t('%CJ')" class="button icon trash" type="button" :disabled="deleting" @click="$emit('delete')" />
                    </LoadingButton>
                    <STViewActionButton v-if="inNavigationBar" ref="actionButton" :action="action" placement="navigation-bar" :loading="loading" :disabled="disabled" data-testid="save-button" />
                    <button v-else-if="canDismiss && barStyle !== 'android'" class="button icon close" type="button" data-testid="close-button" @click="dismiss()" />
                </template>
                <slot name="fixed" />
            </STNavigationBar>
            <main :class="mainClass">
                <slot />
            </main>
            <STToolbar v-if="!hideToolbar && !inNavigationBar">
                <template #left>
                    <slot name="left" />
                </template>
                <template #right>
                    <div v-if="$slots.toolbar" class="editor-button-bar">
                        <slot name="toolbar" />
                    </div>
                    <STButton v-else-if="!compact && isDestructiveViewAction(action) && (canPop || canDismiss) && cancelText !== null" variant="secondary" @click="pop()">
                        {{ cancelText }}
                    </STButton>
                    <STViewActionButton ref="actionButton" :action="action" placement="toolbar" :loading="loading" :disabled="disabled" data-testid="save-button" />
                </template>
            </STToolbar>
            <STButtonToolbar v-else-if="!hideToolbar && (!!$slots.buttons || !!$slots.toolbar)" class="sticky">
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
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STViewActionButton from '@stamhoofd/ui/actions/STViewActionButton.vue';
import { getViewActionPlacement, isDestructiveViewAction } from '@stamhoofd/ui/actions/viewAction';
import { useNavigationBarStyle } from '@stamhoofd/ui/navigation/navigationBarStyle';
import { useIsMobile, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, getCurrentInstance, useTemplateRef } from 'vue';
import LoadingViewTransition from '../containers/LoadingViewTransition.vue';
import { defineEditorContext } from '../inputs/hooks/useEditorContext';
import BackButton from './BackButton.vue';
import LoadingButton from './LoadingButton.vue';
import STButtonToolbar from './STButtonToolbar.vue';
import STNavigationBar from './STNavigationBar.vue';
import STToolbar from './STToolbar.vue';
import type { SaveViewProps } from './SaveViewProps';
import { SaveViewDefaults } from './SaveViewProps';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(
    defineProps<SaveViewProps>(),
    SaveViewDefaults,
);

const canDelete = computed(() => {
    // Check has delete listener
    return !!getCurrentInstance()?.vnode.props?.onDelete;
});

const barStyle = useNavigationBarStyle();
const isPhone = useIsPhone();
const isMobile = useIsMobile();
const compact = isMobile || isPhone;
const inNavigationBar = computed(() => getViewActionPlacement(props.action, compact) === 'navigation-bar');
const actionButton = useTemplateRef<InstanceType<typeof STViewActionButton>>('actionButton');

const canDismiss = useCanDismiss();
const canPop = useCanPop();
// Android always has it on the left, and only shows the back button when there is one, like STNavigationBar. On iOS it
// moves to the left when the main button is on the right.
const closeOnLeft = computed(() => !canPop.value && (inNavigationBar.value || (canDismiss.value && barStyle === 'android')));
const dismiss = useDismiss();
const pop = usePop();
const emit = defineEmits(['save', 'delete']);
defineEditorContext();

// CMD + S = Save
useKeyDown((key, modifiers) => {
    if (key === 's' && (modifiers.ctrl || modifiers.meta)) {
        void saveWithShortcut();
        return true;
    }
    return false;
});

async function saveWithShortcut() {
    // An input can correct or reject its value when it loses focus, which also happens with a click on the save button
    if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement) {
        document.activeElement.blur();
        // Wait until the views have the new value: a date input only sets it a tick after it lost the focus
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    // The button also waits for the delay of a destructive action
    if (!(actionButton.value?.isDisabled ?? props.disabled)) {
        emit('save');
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

form.st-view.save-view-photo {
    @include dark-modus;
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

.save-view-background {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: black;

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
