import type { Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import type { AndroidPhone } from './AndroidPhone.js';

/** Opens the keyboard with a tap on a field that is so low on the screen that the keyboard would cover it. */
export async function openKeyboard(phone: AndroidPhone, { field, button }: { field: Locator; button: Locator }) {
    await field.evaluate(element => element.scrollIntoView({ block: 'end' }));
    const before = await phone.expectLayout({ field, button }, ({ keyboardTop }) => {
        expect(keyboardTop, 'The keyboard is closed').toBeNull();
    });

    await phone.tap(field);
    const after = await phone.expectLayout({ field, button }, ({ keyboardTop, pageTop, pageScroll, elements }) => {
        expect(keyboardTop, 'The keyboard is open').not.toBeNull();
        expect(elements.button.bottom, 'The button is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
        // The button is at the bottom of the page, or in the bar at the top
        const overlaps = elements.field.bottom > elements.button.top && elements.field.top < elements.button.bottom;
        expect(overlaps, 'The button lies over the field').toBe(false);
        expect(elements.field.bottom, 'The field is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
        expect(elements.field.top, 'The field is on the page').toBeGreaterThanOrEqual(pageTop);
        expect(elements.field.covered, 'The field is visible').toBe(false);
        expect(elements.button.covered, 'The button is visible').toBe(false);
        expect(pageScroll, 'The browser moved the page').toBe(0);
    });
    expect(before.elements.field.bottom, 'The keyboard opens over the place where the field was, otherwise this tests nothing').toBeGreaterThan(after.keyboardTop!);
    return before;
}

/** Types in a field, and closes the keyboard: everything has to go back to its place. */
export async function checkKeyboard(phone: AndroidPhone, { field, button, text }: { field: Locator; button: Locator; text: string }) {
    const before = await openKeyboard(phone, { field, button });
    await phone.type(text);
    await expect(field).toHaveValue(text);

    await phone.closeKeyboard();
    await phone.expectLayout({ button }, ({ keyboardTop, pageScroll, elements }) => {
        expect(keyboardTop, 'The keyboard is closed').toBeNull();
        expect(elements.button, 'The button is back at its place').toEqual(before.elements.button);
        expect(pageScroll, 'The browser moved the page').toBe(0);
    });
}
