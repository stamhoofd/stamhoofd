import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { render } from 'vitest-browser-vue';
import { page, userEvent } from 'vitest/browser';
import { defineComponent, h, ref, withDirectives } from 'vue';
import { expect, test } from 'vitest';
import TooltipDirective from '#directives/Tooltip.ts';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';

function renderButton(text = ref<string | null>('Bewerken')) {
    const harness = defineComponent({
        setup() {
            return () => h('div', [
                withDirectives(
                    h('button', { 'type': 'button', 'data-testid': 'tooltip-target' }, 'Knop'),
                    [[TooltipDirective, text.value]],
                ),
                h('button', { 'type': 'button', 'data-testid': 'other', 'style': 'margin-left: 300px' }, 'Andere knop'),
            ]);
        },
    });

    return render(TestAppWithModalStackComponent, {
        props: {
            root: new ComponentWithProperties(harness, {}),
        },
    });
}

test('shows the tooltip while the mouse rests on the element', async () => {
    renderButton();

    await page.getByTestId('tooltip-target').hover();
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Bewerken');

    await page.getByTestId('other').hover();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});

test('shows the tooltip below the element as its description while it has keyboard focus', async () => {
    renderButton();
    const target = page.getByTestId('tooltip-target');

    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(target.element());
    const tooltip = page.getByRole('tooltip');
    await expect.element(tooltip).toHaveTextContent('Bewerken');
    expect(target.element().getAttribute('aria-describedby')).toBe(tooltip.element().id);
    expect((tooltip.element() as HTMLElement).style.top).toBe(target.element().getBoundingClientRect().bottom + 'px');

    await userEvent.keyboard('{Tab}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
    expect(target.element().hasAttribute('aria-describedby')).toBe(false);
});

test('hides the tooltip on Escape', async () => {
    renderButton();

    await userEvent.keyboard('{Tab}');
    await expect.element(page.getByRole('tooltip')).toBeVisible();

    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});

test('shows no tooltip without a text, and shows a text that is set later', async () => {
    const text = ref<string | null>(null);
    renderButton(text);

    await userEvent.keyboard('{Tab}');
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    await userEvent.keyboard('{Tab}');
    text.value = 'Deze instelling is vergrendeld';
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Deze instelling is vergrendeld');

    text.value = null;
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});
