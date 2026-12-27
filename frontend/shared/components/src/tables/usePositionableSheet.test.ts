import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import { usePositionableSheet } from './usePositionableSheet';

/** Keeps the content below the handle of a bottom sheet, like a view does. */
const viewStyle = { padding: '40px' };

const Second = defineComponent({ render: () => h('p', { style: viewStyle }, 'Tweede sheet') });

const First = defineComponent({
    setup() {
        const { presentPositionableSheet } = usePositionableSheet();
        const open = (event: MouseEvent) => presentPositionableSheet(event, { components: [new ComponentWithProperties(Second)] });
        return () => h('div', { style: viewStyle }, h('button', { type: 'button', onClick: open }, 'Open tweede'));
    },
});

const App = defineComponent({
    setup() {
        const { presentPositionableSheet } = usePositionableSheet();
        const open = (event: MouseEvent) => presentPositionableSheet(event, { components: [new ComponentWithProperties(First)] }, { width: 290 });
        return () => h('button', { type: 'button', onClick: open }, 'Open eerste');
    },
});

const countSheets = () => ({
    bottom: document.querySelectorAll('.st-bottom-sheet').length,
    positionable: document.querySelectorAll('.positionable-sheet').length,
});

test.each([
    { width: 390, type: 'bottom' as const },
    { width: 800, type: 'bottom' as const },
    { width: 801, type: 'positionable' as const },
])('opens every sheet as a $type sheet at $width px, also from another sheet, and returns the focus', async ({ width, type }) => {
    await page.viewport(width, 700);
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(App) },
        global: { provide: { navigation_bottomSheetSurface: STBottomSheet } },
    });
    const first = page.getByRole('button', { name: 'Open eerste' });
    const second = page.getByRole('button', { name: 'Open tweede' });

    await first.click();
    await expect.element(second).toBeVisible();
    expect(countSheets()).toEqual({ bottom: 0, positionable: 0, [type]: 1 });

    await second.click();
    await expect.element(page.getByText('Tweede sheet')).toBeVisible();
    expect(countSheets()).toEqual({ bottom: 0, positionable: 0, [type]: 2 });

    await userEvent.keyboard('{Escape}');
    await expect.poll(countSheets).toEqual({ bottom: 0, positionable: 0, [type]: 1 });
    await expect.element(second).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    await expect.poll(countSheets).toEqual({ bottom: 0, positionable: 0 });
    await expect.element(first).toHaveFocus();
});

// The surface has a border of 1px
test.each([
    { name: 'below the button, when it fits there', top: 100, expected: { top: 156, bottom: 456 } },
    { name: 'above the button, when it only fits there', top: 500, expected: { top: 184, bottom: 484 } },
    { name: 'over a part of the button, when it fits on neither side', top: 280, expected: { top: 286, bottom: 586 } },
])('a sheet with a minimum height opens $name', async ({ top, expected }) => {
    await page.viewport(1000, 600);
    const Content = defineComponent({ render: () => h('div', { style: { height: '300px' } }, 'Inhoud') });
    const Opener = defineComponent({
        setup() {
            const { presentPositionableSheet } = usePositionableSheet();
            const open = (event: MouseEvent) => presentPositionableSheet(event, { components: [new ComponentWithProperties(Content)] }, { minimumHeight: 300 });
            return () => h('button', { type: 'button', style: { position: 'fixed', top: `${top}px`, height: '40px' }, onClick: open }, 'Open');
        },
    });
    render(TestAppWithModalStackComponent, { props: { root: new ComponentWithProperties(Opener) } });

    await page.getByRole('button', { name: 'Open' }).click();
    await expect.element(page.getByText('Inhoud')).toBeVisible();
    await expect.poll(() => {
        const { top, bottom } = page.getByText('Inhoud').element().getBoundingClientRect();
        return { top: Math.round(top), bottom: Math.round(bottom) };
    }).toEqual(expected);
});
