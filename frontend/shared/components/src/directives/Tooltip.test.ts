import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { render } from 'vitest-browser-vue';
import { page, userEvent } from 'vitest/browser';
import { defineComponent, h, ref, withDirectives } from 'vue';
import { expect, test, vi } from 'vitest';
import TooltipDirective from '#directives/Tooltip.ts';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';

function renderButton(text = ref<string | null>('Bewerken'), attributes: Record<string, unknown> = {}, visible = ref(true)) {
    const harness = defineComponent({
        setup() {
            return () => h('div', [
                visible.value
                    ? withDirectives(
                            h('button', { 'type': 'button', 'data-testid': 'tooltip-target', ...attributes }, 'Knop'),
                            [[TooltipDirective, text.value]],
                        )
                    : null,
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

test('Escape only hides the tooltip, not what is below it', async () => {
    const keydown = vi.fn();
    document.addEventListener('keydown', keydown);
    try {
        renderButton();
        await userEvent.keyboard('{Tab}');
        await expect.element(page.getByRole('tooltip')).toBeVisible();

        await userEvent.keyboard('{Escape}');
        await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
        expect(keydown.mock.calls.filter(([event]) => (event as KeyboardEvent).key === 'Escape')).toEqual([]);
        expect(page.getByTestId('tooltip-target').element().hasAttribute('aria-describedby')).toBe(false);
    } finally {
        document.removeEventListener('keydown', keydown);
    }
});

test('hides the tooltip when the element is used with the keyboard', async () => {
    const click = vi.fn();
    renderButton(undefined, { onClick: click });

    await userEvent.keyboard('{Tab}');
    await expect.element(page.getByRole('tooltip')).toBeVisible();

    await userEvent.keyboard('{Enter}');
    expect(click).toHaveBeenCalledTimes(1);
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});

test('keeps the description that the element already has', async () => {
    renderButton(undefined, { 'aria-describedby': 'uitleg' });
    const target = page.getByTestId('tooltip-target');

    await userEvent.keyboard('{Tab}');
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    expect(target.element().getAttribute('aria-describedby')).toBe('uitleg');

    await userEvent.keyboard('{Tab}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
    expect(target.element().getAttribute('aria-describedby')).toBe('uitleg');
});

test('keeps the tooltip while the element still has the mouse or the keyboard focus', async () => {
    renderButton();

    await userEvent.keyboard('{Tab}');
    await page.getByTestId('tooltip-target').hover();
    await page.getByTestId('other').hover();
    await new Promise(resolve => setTimeout(resolve, 100));
    await expect.element(page.getByRole('tooltip')).toBeVisible();

    await page.getByTestId('tooltip-target').hover();
    await userEvent.keyboard('{Tab}');
    await new Promise(resolve => setTimeout(resolve, 100));
    await expect.element(page.getByRole('tooltip')).toBeVisible();

    await page.getByTestId('other').hover();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});

test('shows no tooltip for an element that is removed while the mouse rests on it', async () => {
    const visible = ref(true);
    renderButton(undefined, {}, visible);

    await page.getByTestId('tooltip-target').hover();
    visible.value = false;
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
});

test('hides a tooltip whose element is removed right after it showed', async () => {
    const visible = ref(true);
    renderButton(undefined, {}, visible);

    await userEvent.keyboard('{Tab}');
    visible.value = false;
    await new Promise(resolve => setTimeout(resolve, 100));
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});
