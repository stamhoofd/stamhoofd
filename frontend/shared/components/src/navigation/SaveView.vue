<template>
    <LoadingViewTransition :loading="loadingView" :error-box="errorBox">
        <form class="st-view" data-testid="save-view" v-bind="$attrs" novalidate @submit.prevent="save">
            <STNavigationBar :title="title instanceof TranslatedString ? title.toString() : title" :disable-pop="true" :disable-dismiss="true">
                <template v-if="canPop || (!preferLargeButton && ($isMobile || $isPhone))" #left>
                    <BackButton v-if="canPop" @click="pop()" />
                    <STButton v-else-if="$isAndroid || $isIOS" variant="icon" icon="close" :label="$t('%9b')" @click="pop()" />
                    <STButton v-else variant="text" class="selected unbold" @click="pop()">
                        {{ cancelText }}
                    </STButton>
                </template>

                <template #right>
                    <!-- Also on mobile, where the buttons slot moves to the toolbar at the bottom -->
                    <slot name="navigation-buttons" />
                    <template v-if="!$isMobile && !$isPhone">
                        <slot name="buttons" />
                    </template>
                    <STButton v-if="canDelete" v-tooltip="$t('%CJ')" variant="icon" icon="trash" :label="$t('%CJ')" :loading="deleting" :disabled="deleting" @click="$emit('delete')" />
                    <STButton v-if="!preferLargeButton && ($isMobile || $isPhone)" v-tooltip="mobileIcon ? saveText : undefined" :variant="mobileIcon ? 'icon' : 'text'" class="navigation" :class="mobileIcon ? 'highlight' : 'selected'" :icon="mobileIcon" :label="saveText" :disabled="disabled" :loading="loading" :available-at="saveAvailableAt" type="submit" data-testid="save-button">
                        {{ saveText }}
                    </STButton>
                    <template v-else-if="canDismiss && !(!preferLargeButton && ($isMobile || $isPhone))">
                        <STButton variant="icon" icon="close" :label="$t('%9b')" data-testid="close-button" @click="dismiss()" />
                    </template>
                </template>
                <slot name="fixed" />
            </STNavigationBar>
            <main :class="mainClass">
                <slot />
            </main>
            <STToolbar v-if="!hideToolbar && (preferLargeButton || (!$isMobile && !$isPhone))">
                <template #left>
                    <slot name="left" />
                </template>
                <template #right>
                    <div v-if="$slots.toolbar" class="editor-button-bar">
                        <slot name="toolbar" />
                    </div>
                    <STButton v-else-if="!$slots.toolbar && addExtraCancel && (canPop || canDismiss) && cancelText !== null" variant="secondary" @click="pop()">
                        {{ cancelText }}
                    </STButton>
                    <STButton :variant="saveVariant" :icon="saveIcon ?? undefined" :disabled="disabled" :loading="loading" :available-at="saveAvailableAt" type="submit" data-testid="save-button">
                        {{ saveText }}
                        <template #trailing>
                            <STIcon v-if="saveIconRight" :name="saveIconRight" :size="saveVariant === 'destructive' ? 'large' : 'medium'" />
                            <span v-if="saveBadge" class="bubble" v-text="saveBadge" />
                        </template>
                    </STButton>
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
import { isWaiting } from '@stamhoofd/ui/actions/isWaiting';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, getCurrentInstance, ref, watch } from 'vue';
import LoadingViewTransition from '../containers/LoadingViewTransition.vue';
import { defineEditorContext } from '../inputs/hooks/useEditorContext';
import BackButton from './BackButton.vue';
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

const saveAvailableAt = ref<number>();
watch([() => props.availableAt, () => props.availabilityDelay], ([availableAt, delay]) => {
    saveAvailableAt.value = availableAt ?? (delay ? Date.now() + delay : undefined);
}, { immediate: true });

const saveVariant = computed(() => {
    if (props.saveButtonClass === 'destructive') {
        return 'destructive';
    }
    return props.saveButtonClass === 'secundary' || props.saveButtonClass === 'secondary' ? 'secondary' : 'primary';
});
const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
const isIOSOrAndroid = isIOS || isAndroid;
const mobileIcon = computed(() => props.saveIconMobile || (isIOSOrAndroid ? props.saveIcon ?? 'success' : undefined));

const canDismiss = useCanDismiss();
const canPop = useCanPop();
const dismiss = useDismiss();
const pop = usePop();
const emit = defineEmits(['save', 'delete']);
defineEditorContext();

function save() {
    if (!props.disabled && !props.loading && !props.loadingView && !isWaiting(saveAvailableAt.value)) {
        emit('save');
    }
}

useKeyDown((key, modifiers) => {
    // Autofill sends keydown events without a key
    if ((key === 's' || key === 'S') && (modifiers.ctrl || modifiers.meta)) {
        save();
        return true;
    }
    return false;
});
</script>
