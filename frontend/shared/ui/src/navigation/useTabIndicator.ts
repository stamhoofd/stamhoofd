import { onMounted, ref } from 'vue';

/**
 * The place of the selected tab, for a line or surface that slides to it. Call `updateIndicator` when the tabs or the
 * selected tab change: it returns whether the indicator moved.
 */
export function useTabIndicator(getSelectedTab: () => HTMLElement | undefined) {
    const indicator = ref<{ x: number; y: number; width: number; height: number } | null>(null);

    function updateIndicator() {
        const tab = getSelectedTab();
        // Without a size while the tabs are hidden
        const next = tab?.offsetWidth ? { x: tab.offsetLeft, y: tab.offsetTop, width: tab.offsetWidth, height: tab.offsetHeight } : null;
        if (JSON.stringify(next) === JSON.stringify(indicator.value)) {
            return false;
        }
        indicator.value = next;
        return true;
    }

    onMounted(updateIndicator);

    return { indicator, updateIndicator };
}
