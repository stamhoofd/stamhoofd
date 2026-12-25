import { expect, test } from 'vitest';
import type { ViewAction } from './viewAction.ts';
import { getViewActionLook, getViewActionPlacement } from './viewAction.ts';

const actions: Record<ViewAction['type'], ViewAction> = {
    save: { type: 'save' },
    next: { type: 'next' },
    finish: { type: 'finish', text: 'Betalen' },
    send: { type: 'send' },
    action: { type: 'action', text: 'Aanrekenen' },
    destructive: { type: 'destructive', text: 'Verwijderen' },
};

test.each([
    ['save', 'navigation-bar'],
    ['next', 'toolbar'],
    ['finish', 'toolbar'],
    ['send', 'navigation-bar'],
    ['action', 'navigation-bar'],
    ['destructive', 'navigation-bar'],
] as const)('in a small window %s goes in the %s', (type, placement) => {
    expect(getViewActionPlacement(actions[type], true)).toBe(placement);
});

test.each(Object.values(actions))('on a desktop $type goes in the toolbar', (action) => {
    expect(getViewActionPlacement(action, false)).toBe('toolbar');
});

test.each([
    // A checkmark means done, so only saving gets it
    ['save', { shape: 'icon', color: 'primary', icon: 'success' }],
    ['send', { shape: 'icon', color: 'primary', icon: 'send' }],
    ['action', { shape: 'pill', color: 'primary' }],
    ['destructive', { shape: 'pill', color: 'destructive' }],
] as const)('%s in the navigation bar of iOS and Android', (type, look) => {
    expect(getViewActionLook(actions[type], 'navigation-bar', 'iOS')).toEqual(look);
    expect(getViewActionLook(actions[type], 'navigation-bar', 'android')).toEqual(look);
});

test.each(['save', 'send', 'action', 'destructive'] as const)('%s is a button in the navigation bar on web', (type) => {
    expect(getViewActionLook(actions[type], 'navigation-bar', 'macOS')).toEqual({
        shape: 'button',
        color: type === 'destructive' ? 'destructive' : 'primary',
        icon: type === 'send' ? 'send' : undefined,
        suffixIcon: undefined,
    });
});

test.each([
    ['toolbar', 'iOS', 'download'],
    ['toolbar', 'macOS', 'download'],
    ['navigation-bar', 'macOS', 'download'],
    ['navigation-bar', 'android', 'download'],
    // Never an icon next to a text in the navigation bar of iOS
    ['navigation-bar', 'iOS', undefined],
] as const)('an action with an icon in the %s on %s', (placement, os, icon) => {
    expect(getViewActionLook({ type: 'action', text: 'Exporteren', icon: 'download' }, placement, os).icon).toBe(icon);
});

test('saving stays a checkmark on phones, also with another icon', () => {
    expect(getViewActionLook({ type: 'save', icon: 'lock' }, 'navigation-bar', 'android').icon).toBe('success');
});

test('only the next step has an arrow in the toolbar', () => {
    const withArrow = Object.values(actions).filter(action => getViewActionLook(action, 'toolbar', 'iOS').suffixIcon === 'arrow-right');
    expect(withArrow.map(action => action.type)).toEqual(['next']);
});
