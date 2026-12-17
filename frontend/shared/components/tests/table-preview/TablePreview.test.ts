import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { expect, onTestFinished, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { cdp, page, userEvent } from 'vitest/browser';
import 'virtual:vite-svg-2-webfont.css';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import LongPressDirective from '#directives/LongPress.ts';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import TestAppWithModalStackComponent from '../helpers/TestAppWithModalStackComponent.vue';
import type { ComponentCustomProperties } from 'vue';
import { nextTick, reactive } from 'vue';
import { dinnerOrders, orders } from './orders';
import type { PreviewOptions } from './orders';
import TablePreview from './TablePreview.vue';

async function capture(name: string) {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations === 1).map(animation => animation.finished.catch(() => undefined)));
    expect(document.body.innerText).not.toMatch(/%[a-zA-Z0-9]+|undefined|NaN/);
    await page.screenshot({ path: name + '-' + window.innerWidth + '.png' });
}

async function mount(width: number, props: PreviewOptions = {}, ios = false) {
    const height = props.spaghetti || props.members ? (width === 390 ? 780 : 1250) : 720;
    if (height > 720) {
        // Keep the entire test viewport at native scale in the Chromium runner.
        await cdp().send('Emulation.setDeviceMetricsOverride', { width: 1280, height, deviceScaleFactor: 1, mobile: false });
        onTestFinished(async () => {
            await cdp().send('Emulation.clearDeviceMetricsOverride');
        });
    }
    await page.viewport(width, height);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = new ComponentWithProperties(NavigationController, {
        root: new ComponentWithProperties(TablePreview, props),
    });
    render(TestAppWithModalStackComponent, {
        props: { root },
        global: {
            components: { STErrorsDefault, STNavigationBar },
            config: {
                globalProperties: {
                    $t,
                    STAMHOOFD,
                    $isIOS: ios,
                    $isMobile: width < 600,
                    $isPhone: width < 600,
                } as ComponentCustomProperties,
            },
            directives: { autofocus: {}, tooltip: {}, longPress: LongPressDirective },
        },
    });
    await expect.element(page.getByTestId(props.original ? 'table-row' : 'display').first()).toBeVisible();
    await document.fonts.ready;
    await userEvent.hover(document.querySelector<HTMLElement>('.preview-table h1')!);
}

for (const width of [1280, 390]) {
    test(`Bestellingen op ${width}px`, async () => {
        await mount(width);
        expect(document.querySelector('.due')?.textContent?.replaceAll('\u00a0', ' ')).toBe('Nog € 5,00');
        expect(document.querySelector('.heading > strong')?.textContent?.replaceAll('\u00a0', ' ')).toBe('€ 46,00');
        await capture('orders');
        for (const font of ['Metropolis', 'st-icons']) {
            expect((await document.fonts.load('14px ' + font)).length).toBeGreaterThan(0);
        }
        await page.getByTestId('display').click();
        await expect.element(page.getByText('Groeperen op'), { timeout: 8000 }).toBeVisible();
        await capture('display');
        const sheet = document.querySelector<HTMLElement>('[data-testid="display-sheet"]')!;
        sheet.scrollTop = sheet.scrollHeight;
        await capture('fields');
        if (width > 600) {
            sheet.scrollTop = 0;
            await userEvent.click(sheet.querySelector<HTMLElement>('.segmented-control .item')!);
            await capture('columns');
            const heads = () => document.querySelectorAll('.table-head .columns > div').length;
            expect(heads()).toBe(9);
            await userEvent.click(sheet.querySelector<HTMLElement>('.checkbox')!);
            expect(heads()).toBe(8);
            await userEvent.click(sheet.querySelectorAll<HTMLElement>('.segmented-control .item')[1]);
            expect(document.querySelector('.heading')?.textContent).toContain('#184');
        }
    });

    test(`Statusgroepen op ${width}px`, async () => {
        await mount(width, { grouped: true });
        await capture('groups');
        const main = document.querySelector<HTMLElement>('.preview-table main')!;
        main.scrollTop = main.scrollHeight;
        await capture('groups-end');
        main.scrollTop = 0;
        const heading = document.querySelector<HTMLButtonElement>('.group-heading')!;
        await userEvent.click(heading);
        expect(heading.getAttribute('aria-expanded')).toBe('false');
        await capture('collapsed');
        expect(document.querySelector('.labels')?.textContent).toContain('In behandeling');
        await page.getByTestId('display').click();
        await expect.element(page.getByText('Groeperen op'), { timeout: 8000 }).toBeVisible();
        await capture('display-grouped');
        const status = document.querySelectorAll<HTMLElement>('[data-testid="display-sheet"] .checkbox')[5];
        await userEvent.click(status);
        await page.getByTestId('close-button').first().click();
        await expect.element(page.getByTestId('display')).toBeVisible();
        expect(document.querySelectorAll('.group-heading')).toHaveLength(5);
        expect(document.querySelectorAll('.labels')).toHaveLength(4);
        expect(document.querySelector('.labels')?.textContent).not.toContain('In behandeling');
        await capture('hidden-status');
    });

    test(`Laden op ${width}px`, async () => {
        await mount(width, { grouped: true, loading: true });
        await capture('loading');
    });

    test(`Selectieacties op ${width}px`, async () => {
        await mount(width);
        await page.getByTestId('more-button').first().click();
        await expect.element(page.getByText('Alles selecteren')).toBeVisible();
        expect(document.querySelectorAll('.context-menu-item')).toHaveLength(width === 390 ? 3 : 2);
        await capture('actions');
        await page.getByText('Alles selecteren').click();
        await expect.poll(() => document.querySelectorAll('.preview-row.selected').length).toBe(6);
    });

    test(`Selecteren op ${width}px`, async () => {
        await mount(width);
        if (width === 390) {
            await page.getByTestId('more-button').first().click();
            await page.getByText('Selecteren', { exact: true }).click();
            await expect.poll(() => document.querySelectorAll('.preview-row .checkbox').length).toBe(6);
        }
        const checks = document.querySelectorAll<HTMLElement>('.preview-row .checkbox');
        if (width > 600) {
            await userEvent.hover(checks[0]);
            await capture('hover');
        }
        await userEvent.click(checks[0]);
        await userEvent.click(checks[1]);
        expect(document.querySelectorAll('.preview-row.selected')).toHaveLength(2);
        const selected = document.querySelectorAll('.preview-row.selected');
        expect(getComputedStyle(selected[0]).backgroundColor).toBe(getComputedStyle(selected[1]).backgroundColor);
        await capture('selected');
        await userEvent.click(checks[2], { button: 'right' });
        await expect.element(page.getByTestId('context-menu-item-title').first()).toBeVisible();
        const active = getComputedStyle(document.querySelector('.preview-row.open-context-menu')!);
        expect(active.backgroundColor).toBe(getComputedStyle(document.querySelector('.preview-row.selected')!).backgroundColor);
        expect(active.outlineStyle).toBe('solid');
        expect(active.outlineWidth).toBe('1px');
        await capture('context');
    });
}

function checkMobileRow(selector: string) {
    const row = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(element => element.textContent?.includes('Lotte Peeters'))!;
    const cells = row.querySelectorAll<HTMLElement>(':scope > div');
    expect(getComputedStyle(cells[0]).fontSize).toBe('16px');
    expect(getComputedStyle(cells[1]).fontSize).toBe('14px');
    expect(cells[2].getBoundingClientRect().top - cells[1].getBoundingClientRect().top).toBe(20);
    const title = cells[0].getBoundingClientRect();
    expect(title.x).toBe(15);
    expect(title.width).toBe(375);
    const method = cells[3];
    expect(method.textContent).toContain('Kerkstraat');
    expect(method.scrollWidth).toBeGreaterThan(method.clientWidth);
    expect(getComputedStyle(method).textOverflow).toBe('ellipsis');
    expect(method.getBoundingClientRect().height).toBeLessThanOrEqual(20);
}

test('Eén extra artikel', async () => {
    await mount(390, { data: [{ ...orders[0], items: orders[0].items.slice(0, 4) }] });
    expect(document.querySelector('.order')?.textContent).toContain('+ 1 ander artikel');
});

test('Huidige mobiele tabel', async () => {
    await mount(390, { original: true });
    await capture('original');
    checkMobileRow('.table-row .columns');
});

test('Automatische mobiele statusgroepen', async () => {
    await mount(390, { automatic: true, grouped: true });
    const names = Array.from(document.querySelectorAll('.group-name'), element => element.textContent);
    expect(names).toContain('Verwerkt');
    expect(names).toContain('Ligt klaar');
    const icon = document.querySelector('.group-heading .icon.text-size')!;
    const title = document.querySelector('.automatic > div')!;
    expect(title.getBoundingClientRect().x).toBe(icon.getBoundingClientRect().x);
    await capture('automatic-groups');
});

test('Automatische mobiele rij', async () => {
    await mount(390, { automatic: true });
    await capture('automatic');
    checkMobileRow('.automatic');
    expect(document.querySelector('.automatic')?.textContent).toContain('Geannuleerd');
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    await userEvent.click(document.querySelector<HTMLElement>('[data-testid="display-sheet"] .checkbox')!);
    await page.getByTestId('close-button').first().click();
    await expect.element(page.getByTestId('display')).toBeVisible();
    expect(document.querySelector('.automatic')?.textContent).not.toContain('Geannuleerd');
    await page.viewport(1280, 720);
    await expect.element(page.getByTestId('table-head')).toBeVisible();
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    expect(document.querySelector('.segmented-control')).toBeNull();
});

test('Groeperen op methode zonder statusicoon', async () => {
    await mount(1280, { neutral: true });
    await capture('method');
});

test('Grote aantallen', async () => {
    await mount(1280, { grouped: true, counts: [12483, 1382, 341, 8702, 4] });
    await expect.element(page.getByText('22.912')).toBeVisible();
    await capture('counts');
});

test('Omgekeerde groepen houden hun eigen aantal', async () => {
    await mount(1280, { grouped: true, reverse: true, counts: [12483, 1382, 341, 8702, 4] });
    const first = document.querySelector('.group-heading')!;
    expect(first.textContent).toContain('Geannuleerd');
    expect(first.querySelector('.count')?.textContent).toBe('4');
});

test('Rijhoogte boven en in beeld, terugscrollen, venster aanpassen en einde', async () => {
    const data = reactive(Array.from({ length: 24 }, (_, i) => ({ ...orders[i % orders.length], id: String(184 - i) })));
    await mount(1280, { data });
    const main = document.querySelector<HTMLElement>('.preview-table main')!;
    const rows = main.querySelectorAll<HTMLElement>('.preview-row');
    const anchor = rows[6];
    const top = () => anchor.getBoundingClientRect().top;
    main.scrollTop += top() - 52;
    const start = top();
    expect(start).toBeGreaterThan(0);
    expect(start).toBeLessThan(60);
    const before = rows[2].offsetHeight;
    await capture('above-before');
    data[2].note = 'Aanbellen aan de zijdeur. De bel aan de voordeur is stuk.';
    await nextTick();
    await nextTick();
    expect(rows[2].offsetHeight).toBeGreaterThan(before);
    expect(Math.abs(top() - start)).toBeLessThan(1);
    await capture('above-after');

    await capture('return-before');
    const estimated = rows[5].offsetHeight;
    data[5].items = ['2 × Vegetarische lasagne', '1 × Tiramisu', '1 × Water'];
    await nextTick();
    await nextTick();
    expect(rows[5].offsetHeight).toBeGreaterThan(estimated);
    expect(Math.abs(top() - start)).toBeLessThan(1);
    main.scrollTop -= 30;
    await capture('return-after');
    expect(Math.abs(top() - start - 30)).toBeLessThan(1);

    main.scrollTop += 30;
    await capture('resize-before');
    const wide = anchor.offsetHeight;
    await page.viewport(390, 720);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(anchor.offsetHeight).toBeGreaterThan(wide);
    // Stage the narrow frame at the same order. No production resize algorithm runs here.
    main.scrollTop += top() - start;
    await capture('resize-after');

    await capture('inside-before');
    const inside = rows[7].offsetHeight;
    data[7].note = 'Kan je de bestelling bij de buren afgeven als er niemand thuis is?';
    await nextTick();
    await nextTick();
    expect(rows[7].offsetHeight).toBeGreaterThan(inside);
    await capture('inside-after');
    expect(Math.abs(top() - start)).toBeLessThan(1);

    main.scrollTop = main.scrollHeight;
    await capture('end');
    const trailingSpace = main.getBoundingClientRect().bottom - rows[23].getBoundingClientRect().bottom;
    expect(trailingSpace).toBeGreaterThanOrEqual(-1);
    expect(trailingSpace).toBeLessThanOrEqual(12);
});

test('Shift-selectie loopt over de tussentitel en blijft zichtbaar in kolommen', async () => {
    await mount(1280, { grouped: true });
    const checks = document.querySelectorAll<HTMLElement>('.preview-row .checkbox');
    await userEvent.click(checks[0]);
    await userEvent.keyboard('{Shift>}');
    await userEvent.click(checks[4]);
    expect(document.querySelectorAll('.preview-row.selected')).toHaveLength(5);
    await userEvent.click(checks[2]);
    await userEvent.keyboard('{/Shift}');
    expect(document.querySelectorAll('.preview-row.selected')).toHaveLength(3);
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    await userEvent.click(document.querySelector<HTMLElement>('.segmented-control .item')!);
    await expect.poll(() => document.querySelectorAll('.table-row input:checked').length).toBe(3);
    await page.getByTestId('close-button').first().click();
    await capture('columns-open');
    await userEvent.click(document.querySelector<HTMLElement>('.table-row .columns')!);
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    await userEvent.click(document.querySelectorAll<HTMLElement>('.segmented-control .item')[1]);
    expect(document.querySelectorAll('.preview-row.selected')).toHaveLength(2);
});

test('Alles selecteren werkt op de filter inclusief ingeklapte rijen', async () => {
    await mount(1280, { grouped: true, newOnly: true });
    const button = document.querySelector<HTMLElement>('.group-heading')!;
    expect(document.querySelectorAll('.preview-row')).toHaveLength(2);
    await userEvent.click(button);
    expect(document.querySelectorAll('.preview-row')).toHaveLength(0);
    await page.getByTestId('more-button').first().click();
    await page.getByText('Alles selecteren').click();
    await expect.element(page.getByText('Alles selecteren')).not.toBeInTheDocument();
    await userEvent.click(button);
    await expect.poll(() => document.querySelectorAll('.preview-row.selected').length).toBe(2);
    await page.getByRole('searchbox').fill('zzzz');
    await expect.element(page.getByRole('button', { name: $t('%x') })).toBeVisible();
    await page.getByRole('button', { name: $t('%x') }).click();
    await expect.poll(() => document.querySelectorAll('.preview-row').length).toBe(6);
    expect(Array.from(document.querySelectorAll<HTMLElement>('.preview-row.selected'), row => row.dataset.id)).toEqual(['184', '183']);
});

test('Kolommen volgen de gekozen sorteervolgorde', async () => {
    await mount(1280);
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    const selects = document.querySelectorAll<HTMLSelectElement>('[data-testid="display-sheet"] select');
    await userEvent.selectOptions(selects[2], 'Totaal');
    await userEvent.selectOptions(selects[3], 'Laagste eerst');
    await userEvent.click(document.querySelector<HTMLElement>('.segmented-control .item')!);
    await expect.poll(() => document.querySelector('.table-row .columns')?.textContent).toContain('Roos Willems');
    const header = document.querySelectorAll<HTMLElement>('.table-head .columns > div')[3];
    expect(header.querySelector('.arrow-up-small')).toBeTruthy();
    await page.getByTestId('close-button').first().click();
    await userEvent.click(header.querySelector('button')!);
    await expect.poll(() => document.querySelector('.table-row .columns')?.textContent).toContain('Lotte Peeters');
    expect(header.querySelector('.arrow-down-small')).toBeTruthy();
    await page.viewport(390, 720);
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    expect(document.querySelector('.segmented-control')).toBeNull();
    expect(document.querySelector<HTMLSelectElement>('[data-testid="display-sheet"] select')?.disabled).toBe(false);
});

test('Een verplaatste sorteerkolom verbergen en opnieuw tonen', async () => {
    await mount(1280, { amountFirst: true });
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    await userEvent.click(document.querySelector<HTMLElement>('.segmented-control .item')!);
    const sheet = document.querySelector<HTMLElement>('[data-testid="display-sheet"]')!;
    const total = sheet.querySelectorAll<HTMLElement>('.checkbox')[2];
    await userEvent.click(total);
    await userEvent.selectOptions(sheet.querySelectorAll('select')[2], 'Totaal');
    await userEvent.selectOptions(sheet.querySelectorAll('select')[3], 'Laagste eerst');
    await expect.poll(() => document.querySelector('.table-row .columns')?.textContent).toContain('Roos Willems');
    expect(getComputedStyle(document.querySelector('.sort-arrow')!).visibility).toBe('hidden');
    await userEvent.click(total);
    const first = document.querySelector('.table-head .columns > div')!;
    expect(first.textContent).toContain('Totaal');
    expect(first.querySelector('.arrow-up-small')).toBeTruthy();
    await expect.poll(() => document.querySelector('.table-row .columns')?.textContent).toContain('Roos Willems');
});

test('Rechtsklik op het actiemenu toont dezelfde selectieacties', async () => {
    await mount(1280);
    await userEvent.click(document.querySelector<HTMLElement>('[data-testid="more-button"]')!, { button: 'right' });
    await expect.element(page.getByText('Alles selecteren')).toBeVisible();
    await expect.element(page.getByText('Alles deselecteren')).toBeVisible();
    expect(document.querySelectorAll('.context-menu-item')).toHaveLength(2);
});

test('Kolomkeuze via de kop blijft behouden bij een tweede keuze in Weergave', async () => {
    await mount(1280);
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    await userEvent.click(document.querySelector<HTMLElement>('.segmented-control .item')!);
    await page.getByTestId('close-button').first().click();
    const header = document.querySelector<HTMLElement>('.table-head')!;
    await userEvent.click(header, { button: 'right' });
    await expect.element(page.getByTestId('context-menu-item').first()).toBeVisible();
    const total = Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find(item => item.textContent?.trim() === 'Totaal')!;
    await userEvent.click(total);
    await expect.poll(() => header.textContent).not.toContain('Totaal');
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    const checks = document.querySelectorAll<HTMLElement>('[data-testid="display-sheet"] .checkbox');
    expect(checks[2].querySelector('input')?.checked).toBe(false);
    await userEvent.click(checks[1]);
    expect(header.textContent).not.toContain('Totaal');
    expect(header.textContent).not.toContain('Betaalstatus');
});

test('Klikken op de rij en het selectievakje wijzigt de selectie precies één keer', async () => {
    await mount(1280);
    const row = document.querySelector<HTMLElement>('.preview-row')!;
    const title = row.querySelector<HTMLElement>('.heading')!;
    const checkbox = row.querySelector<HTMLElement>('.checkbox')!;
    const checked = () => row.querySelector('input')?.checked;
    await userEvent.click(title);
    expect(checked()).toBe(true);
    await userEvent.click(checkbox);
    expect(checked()).toBe(false);
    // On macOS Control-click opens the native context menu.
    const modifier = navigator.platform.startsWith('Mac') ? 'Meta' : 'Control';
    await userEvent.keyboard('{' + modifier + '>}');
    await userEvent.click(checkbox);
    expect(checked()).toBe(true);
    await userEvent.click(title);
    await userEvent.keyboard('{/' + modifier + '}');
    expect(checked()).toBe(false);

    for (const key of ['ctrlKey', 'metaKey']) {
        checkbox.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true }));
        await nextTick();
        expect(checked()).toBe(true);
        title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true }));
        await nextTick();
        expect(checked()).toBe(false);
    }
});

test('Lange groepsnaam laat op mobiel ruimte voor het aantal', async () => {
    await mount(390, { neutral: true });
    const heading = Array.from(document.querySelectorAll<HTMLElement>('.group-heading')).find(element => element.textContent?.includes('Kerkstraat'))!;
    heading.scrollIntoView({ block: 'center' });
    await capture('method');
    expect(heading.offsetHeight).toBe(34);
    expect(heading.scrollHeight).toBe(34);
    const name = heading.querySelector<HTMLElement>('.group-name')!;
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
    const count = heading.querySelector<HTMLElement>('.count')!;
    expect(count.textContent).toBe('1');
    expect(count.getBoundingClientRect().right).toBeLessThan(heading.getBoundingClientRect().right);
});

for (const width of [390, 880, 1280]) {
    for (const grouped of [false, true]) {
        test(`Spaghettiavond ${width} ${grouped ? 'groepen' : 'lijst'}`, async () => {
            const mobile = width === 390;
            await mount(width, { spaghetti: true, data: dinnerOrders, grouped, visible: { status: !mobile && !grouped, place: !mobile } });
            await expect.element(page.getByText('187', { exact: true }).first()).toBeVisible();
            expect(document.querySelectorAll('.preview-row:first-of-type .labels > span').length).toBeGreaterThan(0);
            await capture(grouped ? 'dinner-groups' : 'dinner-orders');
            expect(document.querySelector('.labels')?.children.length).toBe(mobile ? 1 : grouped ? 2 : 3);
            expect(document.querySelectorAll('.preview-row .checkbox')).toHaveLength(mobile ? 0 : 187);
            if (grouped && !mobile) {
                const rows = document.querySelectorAll<HTMLElement>('.preview-row');
                await userEvent.click(rows[0]);
                await userEvent.click(rows[1]);
                await userEvent.hover(rows[2]);
                await capture('dinner-selection');
                const hovered = getComputedStyle(rows[2]).backgroundColor;
                expect(hovered).not.toBe(getComputedStyle(rows[4]).backgroundColor);
                const bounds = rows[3].getBoundingClientRect();
                // Open the menu at Sofie without moving the pointer away from the family.
                rows[3].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: width / 2, clientY: bounds.bottom - 5 }));
                await expect.element(page.getByText('Bekijken')).toBeVisible();
                expect(document.querySelectorAll('.preview-row.selected')).toHaveLength(2);
                expect(getComputedStyle(rows[2]).backgroundColor).toBe(hovered);
                expect(getComputedStyle(rows[3]).outlineStyle).toBe('solid');
                await capture('dinner-context');
                return;
            }
            if (!mobile) {
                await cdp().send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1035, deviceScaleFactor: 1, mobile: false });
                await page.viewport(width, 1035);
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            }
            await page.getByTestId('display').click();
            await expect.element(page.getByTestId('display-sheet')).toBeVisible();
            if (mobile) {
                await expect.element(page.getByText('Sluiten', { exact: true })).toBeVisible();
            }
            await capture(grouped ? 'dinner-grouped-sheet' : 'dinner-sheet');
            if (!mobile) {
                await userEvent.click(document.querySelector<HTMLElement>('.segmented-control .item')!);
                await page.getByTestId('close-button').first().click();
                await expect.element(page.getByTestId('table-head')).toBeVisible();
                await page.viewport(width, 680);
                await capture('dinner-columns');
                const lastHeader = document.querySelector('.table-head .columns > div:last-child')!;
                expect(lastHeader.getBoundingClientRect().right).toBeLessThanOrEqual(width);
            }
        });
    }
}

test.each([880, 1280])('Spaghettiavond behoudt de zichtbare velden bij groeperen op %i px', async (width) => {
    await mount(width, { spaghetti: true, data: dinnerOrders, visible: { status: false } });
    await page.viewport(width, 1035);
    await page.getByTestId('display').click();
    await expect.element(page.getByTestId('display-sheet')).toBeVisible();
    const sheet = document.querySelector<HTMLElement>('[data-testid="display-sheet"]')!;
    const checked = () => Array.from(sheet.querySelectorAll<HTMLInputElement>('input[type=checkbox]'), input => input.checked);
    const before = checked();
    expect(before).toEqual([true, true, false, true, true, false, false, false, false, true, true]);
    const [group, order] = sheet.querySelectorAll('select');
    await userEvent.selectOptions(group, 'Status');
    expect(group.selectedOptions[0].textContent?.trim()).toBe('Status');
    expect(order.disabled).toBe(false);
    expect(order.selectedOptions[0].textContent?.trim()).toBe('Nieuw eerst');
    expect(checked()).toEqual(before);
    expect(document.querySelector('.group-heading')).toBeNull();
    expect(document.querySelector('[data-testid="display"] .dot')).toBeNull();
    await capture('dinner-grouped-sheet');
    await userEvent.selectOptions(group, 'Niet groeperen');
    expect(checked()).toEqual(before);
});

test('Lang indrukken start mobiele selectie', async () => {
    await mount(390, {}, true);
    const row = document.querySelector<HTMLElement>('.preview-row')!;
    await userEvent.click(row);
    expect(row.querySelector('.checkbox')).toBeNull();
    const finger = new Touch({ identifier: 1, target: row, clientX: 45, clientY: 190 });
    row.dispatchEvent(new TouchEvent('touchstart', { touches: [finger], changedTouches: [finger], bubbles: true }));
    await expect.poll(() => row.querySelector('input')?.checked).toBe(true);
    const end = new TouchEvent('touchend', { changedTouches: [finger], bubbles: true, cancelable: true });
    row.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
});

test('Spaghettiavond · automatische ledenlijst op de smartphone', async () => {
    await mount(390, { members: true, automatic: true });
    await expect.element(page.getByText('142', { exact: true }).first()).toBeVisible();
    expect(document.querySelector('.style-navigation-title')?.textContent).toContain('Leden');
    const first = document.querySelectorAll('.automatic:first-of-type > div');
    expect(Array.from(first).slice(0, 4).map(cell => cell.textContent?.replaceAll('\u00a0', ' '))).toEqual(['Lotte Peeters', 'Kapoenen', '8 jaar', '€ 0,00']);
    await capture('members');
});
