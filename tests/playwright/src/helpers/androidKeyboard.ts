import type { Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import type { AndroidPhone, ElementLayout } from './AndroidPhone.js';

/** Checks that the keyboard is open, and that nothing covers the field: for a form with its button at the end of the page. */
export async function expectFieldAboveKeyboard(phone: AndroidPhone, field: Locator) {
    return await phone.expectLayout({ field }, ({ keyboardTop, pageTop, elements: { field } }) => {
        expect(keyboardTop, 'The keyboard is open').not.toBeNull();
        expect(field.bottom, 'The field is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
        expect(field.top, 'The field is on the page').toBeGreaterThanOrEqual(pageTop);
        expect(field.covered, 'The field is visible').toBe(false);
    });
}

/** Checks that the keyboard is open, and does not cover the field or the button (or result) that belongs to it. */
export async function expectAboveKeyboard(phone: AndroidPhone, elements: { field: Locator; button: Locator }) {
    return await phone.expectLayout(elements, ({ keyboardTop, pageTop, elements: { field, button } }) => {
        expect(keyboardTop, 'The keyboard is open').not.toBeNull();
        expect(button.bottom, 'The button is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
        expect(field.bottom, 'The field is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
        expect(button.top, 'The button is on the page').toBeGreaterThanOrEqual(pageTop);
        expect(field.top, 'The field is on the page').toBeGreaterThanOrEqual(pageTop);
        // The button is below the field, or in the bar at the top
        expect(field.bottom > button.top && field.top < button.bottom, 'The button lies over the field').toBe(false);
        expect(field.covered, 'The field is visible').toBe(false);
        expect(button.covered, 'The button is visible').toBe(false);
    });
}

/** The browser rounds positions, so an element can end up a pixel next to where it was. */
export function expectSamePlace(actual: ElementLayout, expected: ElementLayout, message: string) {
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        expect(Math.abs(actual[side] - expected[side]), `${message} (${side}: ${actual[side]}, was ${expected[side]})`).toBeLessThanOrEqual(2);
    }
    expect(actual.covered, `${message}, and nothing else covers it`).toBe(expected.covered);
}

/** Opens the keyboard with a tap on a field that is so low on the screen that the keyboard would cover it. */
export async function openKeyboard(phone: AndroidPhone, { field, button }: { field: Locator; button: Locator }) {
    await field.evaluate(element => element.scrollIntoView({ block: 'end' }));
    const before = await phone.expectLayout({ field, button }, ({ keyboardTop }) => {
        expect(keyboardTop, 'The keyboard is closed').toBeNull();
    });

    await phone.tap(field);
    const after = await expectAboveKeyboard(phone, { field, button });
    expect(after.pageScroll, 'The browser moved the page').toBe(0);
    expect(before.elements.field.bottom, 'The keyboard opens over the place where the field was, otherwise this tests nothing').toBeGreaterThan(after.keyboardTop!);
    return before;
}

/** Types in a field, and closes the keyboard: everything has to go back to its place. */
export async function checkKeyboard(phone: AndroidPhone, { field, button, text }: { field: Locator; button: Locator; text: string }) {
    const before = await openKeyboard(phone, { field, button });
    await phone.type(field, text);
    await expectAboveKeyboard(phone, { field, button });

    await phone.closeKeyboard();
    await phone.expectLayout({ field, button }, ({ keyboardTop, pageScroll, pageBottom, elements }) => {
        expect(keyboardTop, 'The keyboard is closed').toBeNull();
        expectSamePlace(elements.button, before.elements.button, 'The button is back at its place');
        // The page can stay scrolled
        expect(elements.field.bottom, 'The field is on the page').toBeLessThanOrEqual(pageBottom);
        expect(elements.field.covered, 'The field is visible').toBe(false);
        expect(pageScroll, 'The browser moved the page').toBe(0);
    });
}
