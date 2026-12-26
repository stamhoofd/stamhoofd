import type { Ref } from 'vue';
import { onBeforeUnmount, onMounted } from 'vue';
import { useResizeObserver } from '../hooks/useResizeObserver.ts';

/** From this width the styles of STDefinitionListItem always place the label next to the value. */
const wideListWidth = 400;

/**
 * Places the labels of a narrow list next to the values when no word of a label or value has to be broken for it, for all the
 * rows or for none. CSS cannot make that choice, because it depends on the content of all the rows.
 *
 * Sets `data-label-beside` on the rows and the width of the labels on the list.
 */
export function useLabelsNextToValues(list: Readonly<Ref<HTMLElement | null>>, isEnabled: () => boolean) {
    function update() {
        const element = list.value;
        if (!element) {
            return;
        }

        const rows = [...element.querySelectorAll<HTMLElement>(':scope > [data-layout="default"][data-size="medium"]')]
            // A list below the value needs the full width
            .filter(row => row.matches(':has(> dt):has(> dd)') && !row.querySelector('dl'));
        for (const row of element.querySelectorAll(':scope > [data-label-beside]')) {
            row.removeAttribute('data-label-beside');
        }

        const width = element.clientWidth;
        if (!isEnabled() || !rows.length || !width || width >= wideListWidth) {
            return;
        }

        const labelWidth = Math.min(Math.max(...rows.map(row => row.querySelector<HTMLElement>('dt > .st-definition-list-item-label')?.offsetWidth ?? 0)) + 1, Math.floor(width * 0.4));
        element.style.setProperty('--st-definition-list-label-width', `${labelWidth}px`);

        for (const row of rows) {
            row.setAttribute('data-label-beside', '');
        }
        // The apps break long words everywhere (body.scss), which hides that a word does not fit
        element.style.overflowWrap = 'normal';
        element.style.wordBreak = 'normal';
        const fits = [...element.querySelectorAll(':scope > [data-label-beside] > dt, :scope > [data-label-beside] > dd > div')].every(cell => cell.scrollWidth <= cell.clientWidth);
        element.style.overflowWrap = '';
        element.style.wordBreak = '';

        if (!fits) {
            for (const row of rows) {
                row.removeAttribute('data-label-beside');
            }
        }
    }

    // Both run before the browser paints. Attributes are not observed, so the update does not trigger itself.
    useResizeObserver(list as Ref<HTMLElement | null>, update);
    let mutationObserver: MutationObserver | undefined;

    onMounted(() => {
        if (!list.value) {
            return;
        }
        update();
        mutationObserver = new MutationObserver(update);
        mutationObserver.observe(list.value, { childList: true, characterData: true, subtree: true });
    });

    onBeforeUnmount(() => {
        mutationObserver?.disconnect();
    });
}
