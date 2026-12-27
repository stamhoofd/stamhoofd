import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import STBottomSheet from '../overlays/STBottomSheet.vue';
import type { PickedIcon, SvgIconOption } from './PickedIcon.ts';
import STIconPicker from './STIconPicker.vue';
import STInputBox from './STInputBox.vue';

const handball: SvgIconOption = { name: 'sports_handball', label: 'Handbal', keywords: 'bal, sport', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24z"/></svg>' };

function renderPicker(props: Record<string, unknown> = {}, initial: PickedIcon | null = { icon: 'tent' }) {
    const icon = ref(initial);
    const color = ref<string | null>('#0053ff');
    const onUpload = vi.fn();
    const View = defineComponent({
        setup: () => () => h(STIconPicker, {
            ...props,
            'modelValue': icon.value,
            'color': color.value,
            'onUpdate:modelValue': (value: PickedIcon | null) => {
                icon.value = value;
            },
            'onUpdate:color': (value: string | null) => {
                color.value = value;
            },
            onUpload,
        }),
    });
    const screen = render(ModalStackComponent, {
        props: { root: new ComponentWithProperties(View) },
        global: { provide: { navigation_bottomSheetSurface: STBottomSheet } },
    });
    return { icon, color, onUpload, screen, trigger: screen.getByRole('button', { name: /^Icoon/ }) };
}

const getIcons = () => page.getByRole('listbox', { name: 'Icoon' });
const getSearch = () => page.getByRole('textbox', { name: 'Zoek een icoon' });
const getIconNames = () => getIcons().getByRole('option').elements().map(option => option.getAttribute('aria-label'));

async function open(trigger: ReturnType<typeof renderPicker>['trigger']) {
    await trigger.click();
    await expect.element(getIcons()).toBeVisible();
}

function chooseFile(file: File) {
    const input = page.getByTestId('icon-file-input').element() as HTMLInputElement;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
}

test('shows the chosen icon, and choosing another one closes the picker', async () => {
    const { icon, trigger } = renderPicker();
    expect(trigger.element().querySelector('.icon.tent')).not.toBeNull();
    await open(trigger);
    await expect.element(getIcons().getByRole('option', { name: 'Tent' })).toHaveAttribute('aria-selected', 'true');

    await getIcons().getByRole('option', { name: 'Muziek' }).click();
    expect(icon.value).toEqual({ icon: 'music' });
    await expect.element(getIcons()).not.toBeInTheDocument();
    expect(trigger.element().querySelector('.icon.music')).not.toBeNull();
    await expect.element(trigger).toHaveFocus();
    await expect.element(trigger).toHaveAccessibleName('Icoon: Muziek');
});

test('choosing a color keeps the picker open', async () => {
    const { icon, color, trigger } = renderPicker();
    await open(trigger);
    await page.getByRole('radio', { name: 'Groen' }).click();
    expect(color.value).toBe('#2fa84f');
    await expect.element(getIcons()).toBeVisible();
    expect(icon.value).toEqual({ icon: 'tent' });
});

test('works with the keyboard', async () => {
    const { icon, trigger } = renderPicker();
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(getSearch()).toHaveFocus();

    // Starts at the chosen icon
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(getIcons().getByRole('option', { name: 'Tent' })).toHaveFocus();
    const names = getIconNames();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(getIcons().getByRole('option', { name: names[names.indexOf('Tent') + 1]! })).toHaveFocus();

    // One row down and up again keeps the column
    const column = () => Math.round(document.activeElement!.getBoundingClientRect().left);
    const before = document.activeElement;
    const left = column();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).not.toBe(before);
    expect(column()).toBe(left);
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(before);

    // Up from the first row goes back to the search field
    await userEvent.keyboard('{Home}{ArrowUp}');
    await expect.element(getSearch()).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Home}{Enter}');
    expect(icon.value).toEqual({ icon: 'calendar-filled' });
});

test('finds icons by a synonym, and Enter chooses the first one', async () => {
    const { icon, trigger } = renderPicker();
    await open(trigger);
    await getSearch().fill('bivak');
    await expect.poll(getIconNames).toEqual(['Tent', 'Kampvuur']);
    await getSearch().fill('repetitie');
    await expect.poll(() => getIconNames()[0]).toBe('Muziek');
    await userEvent.keyboard('{Enter}');
    expect(icon.value).toEqual({ icon: 'music' });
});

test('Escape first clears the search, and then closes the picker', async () => {
    const { icon, trigger } = renderPicker();
    await open(trigger);
    await getSearch().fill('onbestaand');
    await expect.element(page.getByText('Geen resultaten')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(getSearch()).toHaveValue('');
    await userEvent.keyboard('{Escape}');
    await expect.element(getIcons()).not.toBeInTheDocument();
    expect(icon.value).toEqual({ icon: 'tent' });
});

test('only loads another icon set once the user searches, and choosing from it gives the svg', async () => {
    const loadMoreIcons = vi.fn(() => Promise.resolve([handball]));
    const { icon, trigger } = renderPicker({ loadMoreIcons });
    await open(trigger);
    expect(loadMoreIcons).not.toHaveBeenCalled();
    await getSearch().fill('hand');
    await getSearch().fill('handbal');
    await getIcons().getByRole('option', { name: 'Handbal' }).click();
    expect(loadMoreIcons).toHaveBeenCalledOnce();
    expect(icon.value).toEqual({ svg: handball.svg });

    // Shown before the other icons from now on, and also selected in the results
    await expect.element(getIcons()).not.toBeInTheDocument();
    expect(trigger.element().querySelector('svg path')).not.toBeNull();
    await open(trigger);
    await expect.poll(() => getIconNames()[0]).toBe('Ander icoon');
    await getSearch().fill('handbal');
    await expect.element(getIcons().getByRole('option', { name: 'Handbal' })).toHaveAttribute('aria-selected', 'true');
});

test('still finds its own icons when the other set can not load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { trigger } = renderPicker({ loadMoreIcons: () => Promise.reject(new Error('Offline')) });
    await open(trigger);
    await getSearch().fill('bivak');
    await expect.poll(getIconNames).toEqual(['Tent', 'Kampvuur']);
    expect(error).toHaveBeenCalledOnce();
    await getSearch().fill('onbestaand');
    await expect.element(page.getByText('We konden niet alle iconen laden')).toBeVisible();
    error.mockRestore();
});

test('an own svg becomes the icon right away', async () => {
    const { icon, onUpload, trigger } = renderPicker();
    await open(trigger);
    chooseFile(new File([handball.svg], 'icoon.svg', { type: 'image/svg+xml' }));
    await expect.poll(() => icon.value).toEqual({ svg: handball.svg });
    expect(onUpload).not.toHaveBeenCalled();
    await expect.element(getIcons()).not.toBeInTheDocument();
});

test.each([
    ['without shapes', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ['of more than 100 kB', `<svg xmlns="http://www.w3.org/2000/svg"><path d="${'M0 0h1'.repeat(20_000)}"/></svg>`],
])('refuses an svg %s', async (_, svg) => {
    const { icon, trigger } = renderPicker();
    await open(trigger);
    chooseFile(new File([svg], 'icoon.svg', { type: 'image/svg+xml' }));
    await expect.element(page.getByRole('alert')).toBeVisible();
    expect(icon.value).toEqual({ icon: 'tent' });
});

test('refuses a file that is no image', async () => {
    const { onUpload, trigger } = renderPicker();
    await open(trigger);
    chooseFile(new File(['pdf'], 'brief.pdf', { type: 'application/pdf' }));
    await expect.element(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
    expect(onUpload).not.toHaveBeenCalled();
    await getSearch().fill('tent');
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
});

test('the label of an input box names the button', () => {
    const screen = render(() => h(STInputBox, { label: 'Pictogram' }, {
        default: ({ id }: { id: string }) => h(STIconPicker, { id, modelValue: { icon: 'tent' } }),
    }));
    expect(screen.getByRole('button', { name: 'Pictogram' }).element()).not.toBeNull();
});

test('gives another image to the parent to upload', async () => {
    const { icon, onUpload, trigger } = renderPicker();
    await open(trigger);
    const file = new File(['png'], 'foto.png', { type: 'image/png' });
    chooseFile(file);
    await expect.poll(() => onUpload.mock.calls).toEqual([[file]]);
    expect(icon.value).toEqual({ icon: 'tent' });
    await expect.element(getIcons()).not.toBeInTheDocument();
});

test('opens in a bottom sheet with a title on a phone', async () => {
    const { trigger } = renderPicker({ label: 'Icoon' });
    await open(trigger);
    expect(getIcons().element().closest('.st-bottom-sheet')).not.toBeNull();
    await expect.element(page.getByRole('heading', { name: 'Icoon' })).toBeVisible();
});

test('never puts other fields of a saved icon on the page', async () => {
    const { trigger } = renderPicker({}, { svg: handball.svg, innerHTML: '<b data-testid="attack"></b>' } as PickedIcon);
    await open(trigger);
    expect(document.querySelector('[data-testid="attack"]')).toBeNull();
    expect(trigger.element().querySelector('svg path')).not.toBeNull();
});

test('a disabled picker does not open', () => {
    const { trigger } = renderPicker({ disabled: true });
    (trigger.element() as HTMLButtonElement).click();
    expect(getIcons().query()).toBeNull();
});
