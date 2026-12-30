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

function renderPicker(props: Record<string, unknown> = {}, initial: PickedIcon | null = { icon: 'tent' }, initialColor: string | null = '#0053ff') {
    const icon = ref(initial);
    const color = ref(initialColor);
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

async function openOwnIcon() {
    await page.getByRole('button', { name: 'Eigen icoon' }).click();
    await expect.element(page.getByRole('button', { name: 'Bestand kiezen' })).toBeVisible();
}

const useOwnIcon = () => page.getByRole('button', { name: 'Icoon gebruiken' }).click();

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

test('shows the suggestions first with their own name, and every icon only once', async () => {
    const { icon, trigger } = renderPicker({ suggestions: [{ name: 'music', label: 'Orkest' }, { name: 'emergency-exit', label: 'Nooduitgang' }] });
    await open(trigger);
    const names = getIconNames();
    expect(names.slice(0, 2)).toEqual(['Orkest', 'Nooduitgang']);
    expect(names).not.toContain('Muziek');

    await getIcons().getByRole('option', { name: 'Orkest' }).click();
    expect(icon.value).toEqual({ icon: 'music' });
    await expect.element(trigger).toHaveAccessibleName('Icoon: Orkest');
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

test('an own svg shows how it will look, and only becomes the icon once the user confirms', async () => {
    const { icon, color, onUpload, trigger } = renderPicker();
    await open(trigger);
    await openOwnIcon();
    chooseFile(new File([handball.svg], 'icoon.svg', { type: 'image/svg+xml' }));
    await expect.element(page.getByText('Alle vormen krijgen de gekozen kleur')).toBeVisible();
    expect(document.querySelector('.result svg path')).not.toBeNull();
    expect(icon.value).toEqual({ icon: 'tent' });

    await page.getByRole('radio', { name: 'Groen' }).click();
    expect(color.value).toBe('#2fa84f');
    await useOwnIcon();
    expect(icon.value).toEqual({ svg: handball.svg });
    expect(onUpload).not.toHaveBeenCalled();
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
});

test.each([
    ['an svg without shapes', new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], 'icoon.svg', { type: 'image/svg+xml' })],
    ['an svg of more than 100 kB', new File([`<svg xmlns="http://www.w3.org/2000/svg"><path d="${'M0 0h1'.repeat(20_000)}"/></svg>`], 'icoon.svg', { type: 'image/svg+xml' })],
    ['a file that is no image', new File(['pdf'], 'brief.pdf', { type: 'application/pdf' })],
])('refuses %s, also after a good file', async (_, file) => {
    const { icon, onUpload, trigger } = renderPicker();
    await open(trigger);
    await openOwnIcon();
    chooseFile(new File([handball.svg], 'icoon.svg', { type: 'image/svg+xml' }));
    await expect.element(page.getByRole('button', { name: 'Icoon gebruiken' })).toBeVisible();
    chooseFile(file);
    await expect.element(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await expect.element(page.getByRole('button', { name: 'Icoon gebruiken' })).not.toBeInTheDocument();
    expect(icon.value).toEqual({ icon: 'tent' });
    expect(onUpload).not.toHaveBeenCalled();
});

test('a file that takes long to read does not replace a newer one, and one that can not be read shows an error', async () => {
    const { trigger } = renderPicker();
    await open(trigger);
    await openOwnIcon();
    const slow = new File([handball.svg], 'traag.svg', { type: 'image/svg+xml' });
    let finish = (_: string) => {};
    slow.text = () => new Promise((resolve) => {
        finish = resolve;
    });
    chooseFile(slow);
    chooseFile(new File(['png'], 'foto.png', { type: 'image/png' }));
    const imageText = page.getByText('De gekozen kleur heeft geen invloed op het icoontje.');
    await expect.element(imageText).toBeVisible();
    finish(handball.svg);
    await new Promise(resolve => setTimeout(resolve, 50));
    await expect.element(imageText).toBeVisible();

    const moved = new File([handball.svg], 'weg.svg', { type: 'image/svg+xml' });
    moved.text = () => Promise.reject(new DOMException('Not found', 'NotFoundError'));
    chooseFile(moved);
    await expect.element(page.getByRole('alert')).toBeVisible();
});

test('a second click while the view closes does not upload the image twice', async () => {
    const { onUpload, trigger } = renderPicker();
    await open(trigger);
    await openOwnIcon();
    chooseFile(new File(['png'], 'foto.png', { type: 'image/png' }));
    const button = page.getByRole('button', { name: 'Icoon gebruiken' });
    await expect.element(button).toBeVisible();
    const element = button.element() as HTMLElement;
    element.click();
    element.click();
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(onUpload).toHaveBeenCalledOnce();
});

test('Escape goes back from the own icon to the icons', async () => {
    const { trigger } = renderPicker();
    await open(trigger);
    await openOwnIcon();
    await userEvent.keyboard('{Escape}');
    await expect.element(getIcons()).toBeVisible();
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
});

test('a button removes an optional icon together with its color', async () => {
    const { icon, color, trigger } = renderPicker({ optional: true });
    await open(trigger);
    await page.getByRole('button', { name: 'Geen icoon' }).click();
    expect(icon.value).toBeNull();
    expect(color.value).toBeNull();
    await expect.element(trigger).toHaveFocus();
    await expect.element(trigger).toHaveAccessibleName('Icoon');

    await expect.element(getIcons()).not.toBeInTheDocument();
    await open(trigger);
    await expect.element(page.getByRole('button', { name: 'Geen icoon' })).not.toBeInTheDocument();
});

test('a required icon can not be removed', async () => {
    const { trigger } = renderPicker();
    await open(trigger);
    await expect.element(page.getByRole('button', { name: 'Eigen icoon' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Geen icoon' }).query()).toBeNull();
});

test('shows an inherited icon and color until the user chooses something, and a reset goes back to them', async () => {
    const { icon, color, trigger } = renderPicker({ optional: true, placeholder: { icon: 'music' }, placeholderColor: '#2fa84f' }, null, null);
    const isLighter = () => getComputedStyle(trigger.element().querySelector('.thumbnail')!).opacity === '0.6';
    await expect.element(trigger).toHaveAccessibleName('Icoon: Muziek (standaard)');
    expect(isLighter()).toBe(true);

    await open(trigger);
    expect(getIcons().element().querySelector('[aria-selected="true"]')).toBeNull();
    await expect.element(getIcons().getByRole('option', { name: 'Muziek' })).toHaveAttribute('data-inherited');
    await expect.element(page.getByRole('button', { name: 'Reset' })).not.toBeInTheDocument();

    // Only a color: the icon stays inherited
    await page.getByRole('radio', { name: 'Paars' }).click();
    expect(color.value).toBe('#7c4dff');
    expect(icon.value).toBeNull();
    expect(isLighter()).toBe(false);

    await getIcons().getByRole('option', { name: 'Tent' }).click();
    await expect.element(trigger).toHaveAccessibleName('Icoon: Tent');
    await expect.element(getIcons()).not.toBeInTheDocument();
    await open(trigger);
    await page.getByRole('button', { name: 'Reset' }).click();
    expect(icon.value).toBeNull();
    expect(color.value).toBeNull();
    await expect.element(trigger).toHaveAccessibleName('Icoon: Muziek (standaard)');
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
    await openOwnIcon();
    chooseFile(file);
    await expect.element(page.getByText('De gekozen kleur heeft geen invloed op het icoontje.')).toBeVisible();
    expect(onUpload).not.toHaveBeenCalled();
    await useOwnIcon();
    expect(onUpload.mock.calls).toEqual([[file]]);
    expect(icon.value).toEqual({ icon: 'tent' });
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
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
