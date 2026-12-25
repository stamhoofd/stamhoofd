import { expect, test } from 'vitest';
import type { ViewAction } from './viewAction.ts';
import { getViewActionLook, getViewActionPlacement } from './viewAction.ts';

const actions: Record<ViewAction['type'], ViewAction> = {
    save: { type: 'save' },
    next: { type: 'next' },
    finish: { type: 'finish', text: 'Betalen' },
    send: { type: 'send' },
    action: { type: 'action', text: 'Aanrekenen' },
    destructive: { type: 'destructive', text: 'Terugbetalen' },
    confirm: { type: 'confirm', text: 'Verwijderen', destructive: true },
};

test.each([
    ['save', 'navigation-bar'],
    ['next', 'toolbar'],
    ['finish', 'toolbar'],
    ['send', 'navigation-bar'],
    ['action', 'navigation-bar'],
    ['destructive', 'navigation-bar'],
    ['confirm', 'toolbar'],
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
    ['action', { shape: 'pill', color: 'primary', icon: undefined }],
    ['destructive', { shape: 'pill', color: 'destructive', icon: undefined }],
] as const)('%s in the navigation bar', (type, look) => {
    expect(getViewActionLook(actions[type], 'navigation-bar')).toEqual(look);
});

test('an action keeps its icon in both bars, and saving stays a checkmark in the navigation bar', () => {
    const exportAction: ViewAction = { type: 'action', text: 'Exporteren', icon: 'download' };
    expect(getViewActionLook(exportAction, 'navigation-bar').icon).toBe('download');
    expect(getViewActionLook(exportAction, 'toolbar').icon).toBe('download');
    expect(getViewActionLook({ type: 'save', icon: 'lock' }, 'toolbar').icon).toBe('lock');
    expect(getViewActionLook({ type: 'save', icon: 'lock' }, 'navigation-bar').icon).toBe('success');
});

test('a confirmation is only red when it is destructive', () => {
    expect(getViewActionLook(actions.confirm, 'toolbar').color).toBe('destructive');
    expect(getViewActionLook({ type: 'confirm', text: 'Bevestigen' }, 'toolbar').color).toBe('primary');
});

test('only the next step has an arrow in the toolbar', () => {
    const withArrow = Object.values(actions).filter(action => getViewActionLook(action, 'toolbar').suffixIcon === 'arrow-right');
    expect(withArrow.map(action => action.type)).toEqual(['next']);
});
