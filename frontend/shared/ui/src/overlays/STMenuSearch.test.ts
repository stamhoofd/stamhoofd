import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STMenuSearch from './STMenuSearch.vue';

test('searches while the keyboard of a phone still composes the word', () => {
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

    input.dispatchEvent(new CompositionEvent('compositionstart'));
    type('filter');
    expect(query.value).toBe('filter');

    // Removing the whole word does not end it either
    type('');
    expect(query.value).toBe('');
});
