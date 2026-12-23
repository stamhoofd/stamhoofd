import '../../.storybook/preview.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STButton from '../actions/STButton.vue';
import STMessageBox from './STMessageBox.vue';

test.each([
    [undefined, 'info-box'],
    ['info', 'info-box'],
    ['warning', 'warning-box'],
    ['success', 'success-box'],
] as const)('variant %s renders the class %s without interrupting a screen reader', (variant, className) => {
    const { container } = render(STMessageBox, { props: { variant }, slots: { default: 'Melding' } });
    const box = container.querySelector('p')!;

    expect([...box.classList]).toEqual(['st-message-box', className]);
    expect(box.textContent).toBe('Melding');
    expect(box.hasAttribute('role')).toBe(false);
});

test('an error is announced as an alert', async () => {
    const screen = render(STMessageBox, { props: { variant: 'error' }, slots: { default: 'Mislukt' } });

    await expect.element(screen.getByRole('alert')).toHaveTextContent('Mislukt');
    expect(screen.getByRole('alert').element().classList).toContain('error-box');
});

test('has no outer margin, so its parent decides the spacing', () => {
    const { container } = render(STMessageBox, { slots: { default: 'Melding' } });
    const style = getComputedStyle(container.querySelector('p')!);

    expect([style.marginTop, style.marginBottom]).toEqual(['0px', '0px']);
});

test.each([[600, false], [280, true]] as const)('in %i px, the button moves below the text: %s', (width, below) => {
    const { container } = render(() => h('div', { style: `width: ${width}px` }, [
        h(STMessageBox, { size: 'small' }, {
            default: () => 'Koppel Mollie opnieuw om de transactiekosten op te halen.',
            button: () => h(STButton, { variant: 'outline', size: 'small' }, () => 'Opnieuw koppelen'),
        }),
    ]));
    const text = container.querySelector('.text')!.getBoundingClientRect();
    const button = container.querySelector('button')!.getBoundingClientRect();

    expect(button.top >= text.bottom).toBe(below);
    expect(button.left > text.left + 200).toBe(!below);
});

test('small has no icon', () => {
    const { container } = render(STMessageBox, { props: { size: 'small' }, slots: { default: 'Melding' } });

    expect(getComputedStyle(container.querySelector('p')!, '::before').display).toBe('none');
});

test.each([600, 300])('medium has the size of a legacy info-box in %i px', (width) => {
    const text = 'Koppel Mollie opnieuw om de transactiekosten van uitbetalingen op te halen.';
    const { container } = render(() => h('div', { style: `width: ${width}px` }, [
        h(STMessageBox, () => text),
        h('p', { class: 'info-box' }, text),
    ]));
    const [box, legacyBox] = [...container.querySelectorAll('p')].map(p => p.getBoundingClientRect());

    expect([box.width, box.height]).toEqual([legacyBox.width, legacyBox.height]);
});
