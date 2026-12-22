import '../../.storybook/preview.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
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
