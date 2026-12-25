import { expect, test } from 'vitest';
import type { MenuAnchor } from './placeMenu.ts';
import { placeMenu } from './placeMenu.ts';

const viewport = { width: 400, height: 800 };
const margin = { horizontal: 15, top: 5, bottom: 5 };

function place(anchor: MenuAnchor, { coversAnchor = false, height = 300 } = {}) {
    const { left, top, variables } = placeMenu({ coversAnchor, anchor, menu: { width: 250, height }, viewport, margin });
    return { left, top, variables };
}

const leftButton = { left: 20, top: 100, width: 40, height: 40 };
const topRightButton = { left: 340, top: 20, width: 40, height: 40 };
const bottomRightButton = { left: 340, top: 740, width: 40, height: 40 };

test.each([
    ['a button at the left', leftButton, { left: 20, top: 100 }],
    ['a button at the right', topRightButton, { left: 130, top: 20 }],
    ['a button at the bottom', bottomRightButton, { left: 130, top: 480 }],
])('covers %s, aligned with its nearest side', (_, anchor, expected) => {
    expect(place(anchor, { coversAnchor: true })).toMatchObject(expected);
});

test.each([
    ['below a button', leftButton, { left: 20, top: 140 }],
    ['at the right side of a button without room at its right', topRightButton, { left: 130, top: 60 }],
    ['above a button without room below it', bottomRightButton, { left: 130, top: 440 }],
])('opens %s', (_, anchor, expected) => {
    expect(place(anchor)).toMatchObject(expected);
});

test('moves up only as far as needed without room below and above the finger', () => {
    const finger = { left: 100, top: 400, width: 0, height: 0 };

    expect(place(finger, { height: 500 })).toMatchObject({ left: 100, top: 295 });
});

test('stays inside the margins of the screen', () => {
    expect(place({ left: 2, top: 0, width: 10, height: 10 }, { coversAnchor: true })).toMatchObject({ left: 15, top: 5 });
});

test('starts in the middle of the button and swings past its place in the direction it opens', () => {
    expect(place(topRightButton, { coversAnchor: true }).variables).toMatchObject({
        '--menu-x': '105px',
        '--menu-y': '-130px',
        '--menu-swing': '45px',
    });
    expect(place(bottomRightButton, { coversAnchor: true }).variables['--menu-swing']).toBe('-45px');
});

test('scales from the side that touches the button', () => {
    expect(place(topRightButton).variables['--menu-origin']).toBe('230px 0px');
    expect(place(bottomRightButton).variables['--menu-origin']).toBe('230px 300px');
});
