<template>
    <div class="modal-stack-component">
        <NavigationController
            ref="navigationController"
            :inert="hasBottomSheet"
            animation-type="modal"
            :disable-animations="disableAnimations"
            :root="root"
            :initial-components="initialComponents"
            :custom-provide="customProvide"
        />
        <StackComponent ref="stackComponent" @return-to-history-index="returnToHistoryIndex" />
    </div>
</template>

<script lang="ts" setup>
import { computed, getCurrentInstance, inject, onMounted, provide, ref, shallowRef } from 'vue';

import { getExposeProxy, Popup } from '.';
import BottomSheet from './BottomSheet.vue';
import { bottomSheetSurfaceKey } from './BottomSheetSurface.js';
import { ComponentWithProperties, type ComponentWithPropertiesType } from './ComponentWithProperties';
import { HistoryManager } from './HistoryManager';
import NavigationController, { wrapWithNavigationController } from './NavigationController.vue';
import type { PopOptions } from './PopOptions';
import type { PushOptions } from './PushOptions';
import StackComponent from './StackComponent.vue';
import { useFocused } from './utils/navigationHooks';

const props = withDefaults(defineProps<{
    /** Base app view, underneath presented flows. Dismiss closes a presented flow, not its inner stack's last view. */
    root: ComponentWithPropertiesType;
    initialComponents?: ComponentWithPropertiesType[] | null;
    initialPresents?: PushOptions[] | null;
    disableAnimations?: boolean;
}>(), {
    initialComponents: null,
    initialPresents: null,
    disableAnimations: false,
});

const navigationController = ref<(typeof NavigationController) | null>(null);
const stackComponent = ref<(typeof StackComponent) | null>(null);
const parentIsFocused = useFocused();
const bottomSheetSurface = inject(bottomSheetSurfaceKey, null);
const instance = getCurrentInstance();
provide('reactive_modalStackComponent', computed(() => getExposeProxy(instance)));
provide('reactive_navigation_present', present);

onMounted(async () => {
    if (props.initialPresents) {
        for (const p of props.initialPresents) {
            await present(p);
        }
    }
});

function returnToHistoryIndex() {
    // The stack component no longer contains a component with a history index
    // That means we'll need to return focus to the topmost modal
    return navigationController.value?.returnToHistoryIndex();
}

const hasBottomSheet = computed(() => stackComponent.value?.children.some((child: ComponentWithProperties) => child.component === BottomSheet) ?? false);
const activeModal = computed(() => stackComponent.value?.getFocusedComponent(false));
const navigationFocused = computed(() => parentIsFocused.value && !stackComponent.value?.getFocusedComponent());

const customProvide = computed(() => {
    return {
        reactive_navigation_focused: navigationFocused,
    };
});

async function present(options: PushOptions) {
    const component = options.components[options.components.length - 1];

    if (options.animated !== undefined) {
        component.animated = options.animated;
    }

    const requestedStyle = options.modalDisplayStyle ?? component.modalDisplayStyle ?? 'cover';
    component.setDisplayStyle(requestedStyle);
    // Only measured for the styles that depend on it
    let width: number | null = null;
    const getWidth = () => width ??= (stackComponent.value?.$el as HTMLElement | undefined)?.offsetWidth ?? 0;

    // A bottom sheet is for phones. Wider screens, and apps without a surface for it, get a sheet.
    if (requestedStyle === 'bottom-sheet' && bottomSheetSurface && getWidth() <= 800) {
        showInStack(new ComponentWithProperties(BottomSheet, {
            label: options.bottomSheetLabel,
            opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
            root: wrapWithNavigationController(component), // Animates height changes of the views inside it
        }), component, options);
        return;
    }

    // Views pushed on the root navigation controller would open behind a bottom sheet, so present them above it
    let style = requestedStyle === 'bottom-sheet' ? 'sheet' : requestedStyle;
    if (style === 'cover' && hasBottomSheet.value) {
        style = 'popup';
    }

    if (
        (style === 'popup' || style === 'sheet' || style === 'side-view')
        && (
            options.forceModalDisplay === true
            || hasBottomSheet.value
            || getWidth() > 800
            || (style === 'sheet' && getWidth() > 700)
        )
    ) {
        showInStack(new ComponentWithProperties(Popup, {
            root: wrapWithNavigationController(component), // Fixes animation issues because navigation controller animates width and height changes
            className: options.modalClass ?? style,
            style: options.modalCssStyle ?? undefined,
        }), component, options);
        return;
    }

    if (style === 'overlay') {
        stackComponent.value?.show(component);
        return;
    }

    await navigationController.value?.push(options);
}

/** Shows a Popup or BottomSheet above everything, and closes it again with the back button of the browser. */
function showInStack(c: ComponentWithProperties, component: ComponentWithProperties, options: PushOptions) {
    c.inheritFromDisplayer(component); // fixes popup not inheriting from displayer (inherits wrong url)

    const adjustHistory = options?.adjustHistory ?? true;
    HistoryManager.pushState(null, adjustHistory
        ? async (canAnimate: boolean) => {
            await (c.componentInstance() as unknown as ({ pop: (options?: PopOptions) => Promise<unknown> } | null))?.pop({ animated: canAnimate });
        }
        : null, {
        adjustHistory,
        invalid: options.invalidHistory ?? false,
    });
    if (!HistoryManager.active) {
        c.forceCanHaveFocus.value = true;
    }
    c.assignHistoryIndex();
    stackComponent.value?.show(c);
}

function replace(component: ComponentWithPropertiesType, animated = true) {
    const nav = navigationController.value;
    nav?.push({
        components: [component],
        animated,
        replace: nav?.components?.length ?? 0,
    }); // error here is caused by typescript - thinks 'components' is a built in property of vue instead of the data property
}

defineExpose({
    present: shallowRef(present),
    stackComponent: stackComponent,
    hasBottomSheet,
    activeModal,
    replace,
});

</script>
