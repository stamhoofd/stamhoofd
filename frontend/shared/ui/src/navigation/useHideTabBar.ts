import type { MaybeRefOrGetter } from 'vue';
import { computed, inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, toValue, unref, watch } from 'vue';

/**
 * Hides the tab bar of the surrounding TabBarController, e.g. for views with their own toolbar at the bottom.
 */
export function useHideTabBar(options: {
    /** Hide the tab bar while the calling component is visible. */
    whileVisible?: MaybeRefOrGetter<boolean>;
    /**
     * Hide the tab bar while the calling component is kept alive in the background, below the views that are pushed on
     * top of it. Has no effect on the tab bar while another tab is selected.
     */
    whileCovered?: MaybeRefOrGetter<boolean>;
} = {}) {
    const reference = {}; // new object reference
    const injector = inject<any>('reactive_hide_tab_bar', null);
    const state = ref<'visible' | 'covered' | null>(null);

    const hide = computed(() => {
        if (state.value === null) {
            return false;
        }
        return state.value === 'visible' ? toValue(options.whileVisible ?? true) : toValue(options.whileCovered ?? false);
    });

    const register = () => {
        const unwrapped = unref(injector);
        if (unwrapped && unwrapped.register) {
            unwrapped.register(reference);
        }
    };

    const unregister = () => {
        const unwrapped = unref(injector);
        if (unwrapped && unwrapped.unregister) {
            unwrapped.unregister(reference);
        }
    };

    watch(hide, value => value ? register() : unregister());

    onMounted(() => {
        state.value = 'visible';
    });
    onActivated(() => {
        state.value = 'visible';
    });
    onDeactivated(() => {
        state.value = 'covered';
    });
    onBeforeUnmount(unregister);
}
