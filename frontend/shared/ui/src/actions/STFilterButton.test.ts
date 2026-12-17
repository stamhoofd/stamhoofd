import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STFilterButton from './STFilterButton.vue';

test('keeps a custom action labelled when the text is hidden', () => {
    const screen = render(STFilterButton, { props: { label: 'Weergave', icon: 'sliders', active: true } });
    const button = screen.getByRole('button', { name: 'Weergave' }).element();
    expect(button.querySelector('.sliders')).toBeTruthy();
    expect(button.querySelector('.dot')).toBeTruthy();
});
