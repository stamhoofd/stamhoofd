import { Colors } from '@stamhoofd/utility';
import type { SeatingMasterplanElement } from '@stamhoofd/structures';
import { onBeforeUnmount, onMounted, ref } from 'vue';

import { isFilled, isSign } from './figures.ts';

function isDark() {
    return getComputedStyle(document.body).getPropertyValue('--is-dark-mode').trim() === '1';
}

/** Follows the theme of the page: the setting of the device, or the one that a webshop forces */
export function useDarkMode() {
    const dark = ref(isDark());
    const update = () => dark.value = isDark();
    const device = window.matchMedia('(prefers-color-scheme: dark)');
    const observer = new MutationObserver(update);

    onMounted(() => {
        update();
        device.addEventListener('change', update);
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    });
    onBeforeUnmount(() => {
        device.removeEventListener('change', update);
        observer.disconnect();
    });
    return dark;
}

/** The color around a text on the plan, so it stays readable on lines and seats. Null for the background: on a dark figure. */
export function getOutlineColor(element: SeatingMasterplanElement, dark: boolean): string | null {
    return isFilled(element) && Colors.hexToHSL(element.color).l > 65 ? getThemeColor(element.color, dark) : null;
}

/** A sign keeps its color, such as the green of an emergency exit. The icon on it stays readable. */
export function getElementColor(element: SeatingMasterplanElement, dark: boolean): string {
    const isColored = isSign(element) && isFilled(element) && Colors.hexToHSL(element.color).s > 25;
    return isColored ? element.color : getThemeColor(element.color, dark);
}

/** Tables are a part of their zone. They have the same color as a new figure. */
export const tableColor = '#e4e4e7';

const darkColors = new Map<string, string>();

/** Colors are chosen for a light background. In dark mode light and dark change places, and the hue stays the same. */
export function getThemeColor(color: string, dark: boolean): string {
    if (!dark) {
        return color;
    }
    let result = darkColors.get(color);
    if (!result) {
        const { h, s, l } = Colors.hexToHSL(color);
        result = Colors.hslToHex({ h, s, l: Math.max(22, Math.min(92, 108 - l)) });
        darkColors.set(color, result);
    }
    return result;
}
