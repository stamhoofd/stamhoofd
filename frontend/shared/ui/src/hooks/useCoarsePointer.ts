import type { Ref } from 'vue';
import { onBeforeUnmount, ref } from 'vue';

/**
 * Whether the main pointer is a finger (`pointer: coarse`), like the CSS media query. Updates when that changes, such as
 * when a tablet gets a mouse. For a prop that has to follow the media query, such as the size of a button.
 */
export function useCoarsePointer(): Ref<boolean> {
    const query = matchMedia('(pointer: coarse)');
    const coarse = ref(query.matches);
    const update = () => {
        coarse.value = query.matches;
    };
    query.addEventListener('change', update);
    onBeforeUnmount(() => {
        query.removeEventListener('change', update);
    });
    return coarse;
}
