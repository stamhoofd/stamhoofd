import { inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, unref } from 'vue';

/**
 * Hides the tab bar of the surrounding TabBarController while the calling component is active,
 * e.g. for views with their own toolbar at the bottom.
 */
export function useHideTabBar() {
    const reference = {}; // new object reference
    const injector = inject<any>('reactive_hide_tab_bar', null);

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

    onMounted(register);
    onActivated(register);
    onDeactivated(unregister);
    onBeforeUnmount(unregister);
}
