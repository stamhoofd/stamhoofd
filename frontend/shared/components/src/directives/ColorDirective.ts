import type { ObjectDirective } from 'vue';
import { ColorHelper } from '../ColorHelper.ts';

export const ColorDirective: ObjectDirective<HTMLElement, string | { id: string } | null | undefined> = {
    // called right before the element is inserted into the DOM.
    beforeMount(el, binding) {
        if (!binding.value) {
            return;
        }
        const id: string = typeof binding.value === 'string' ? binding.value : binding.value.id;
        el.classList.add('st-color-directive'); // Fixes dark mode colors

        ColorHelper.setColor(id.startsWith('#') ? id : ColorHelper.getColorForId(id), el);
    },
};
