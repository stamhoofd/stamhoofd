import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STMenuSearch from './STMenuSearch.vue';

function renderSearch() {
    const query = ref('');
    const { container } = render(() => h(STMenuSearch, {
        'modelValue': query.value,
        'onUpdate:modelValue': (value: string) => {
            query.value = value;
        },
    }));
    const input = container.querySelector('input')!;
    const type = (value: string) => {
        input.value = value;
        input.dispatchEvent(new InputEvent('input', { isComposing: true }));
    };

    return { query, input, type };
}

test('searches while the keyboard of a phone still composes the word', () => {
    const { query, input, type } = renderSearch();

    input.dispatchEvent(new CompositionEvent('compositionstart'));
    type('filter');
    expect(query.value).toBe('filter');

    // Removing the whole word does not end it either
    type('');
    expect(query.value).toBe('');
});

test('stays empty when the parent clears it before the keyboard of a phone finished the word', async () => {
    const { query, input, type } = renderSearch();

    input.dispatchEvent(new CompositionEvent('compositionstart'));
    type('kap');
    await nextTick();
    // E.g. after a choice in the list
    query.value = '';
    await nextTick();
    expect(input.value).toBe('');

    input.dispatchEvent(new CompositionEvent('compositionend'));
    expect(query.value).toBe('');
});
