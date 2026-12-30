import type { ViewActionIcon } from '@stamhoofd/ui/actions/viewAction';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import type { ContextMenuLike } from '#overlays/ContextMenuTypes.ts';
import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';

type BaseViewAction = {
    /** Text of the button or menu item. The tooltip and accessible name of an icon. */
    name: string;
    enabled?: boolean;
    loading?: boolean;
};

type ViewActionHandler = {
    /** Gets the pressed button, or the menu button for an action in the menu, so it can open a menu there. */
    action: (button: HTMLElement) => unknown;
};

/** An action on the subject of a view, next to the main button of a SaveView. */
export type SecondaryViewAction = BaseViewAction & ((ViewActionHandler & {
    /** What the user opened the view for, such as marking a transfer as paid or reviewing a notification: a button with text at the bottom. At most one per view. */
    placement: 'main';
    icon?: ViewActionIcon;
    /** Shown, but not possible yet, such as submitting an incomplete form. */
    disabled?: boolean;
    testId?: string;
}) | (ViewActionHandler & {
    /** Editing the whole view, or often used with an icon that is clear without text. In the navigation bar, at most three per view. */
    placement: 'icon';
    icon: string;
    testId?: string;
}) | ((ViewActionHandler | {
    /** Opens a submenu instead */
    childMenu: ContextMenuLike;
}) & {
    /** Everything else, in the menu with more actions in the navigation bar. */
    placement?: 'menu';
    icon: string;
    /** Red, and in the last group of the menu. */
    destructive?: boolean;
}));

/** Divides the actions of a view over its bars: the main button is in the toolbar at the bottom, everything else in the navigation bar. */
export function useViewActions(actions: MaybeRefOrGetter<SecondaryViewAction[]>) {
    const enabled = computed(() => toValue(actions).filter(action => action.enabled !== false));

    const main = computed(() => enabled.value.find(action => action.placement === 'main'));
    const icons = computed(() => enabled.value.filter(action => action.placement === 'icon'));
    const menu = computed(() => enabled.value.filter(action => action.placement === undefined || action.placement === 'menu'));

    return { main, icons, menu };
}

/** Opens the menu with the other actions of a view, with the destructive ones in the last group. */
export async function showViewActionsMenu(actions: SecondaryViewAction[], event: MouseEvent) {
    const isDestructive = (action: SecondaryViewAction) => 'destructive' in action && !!action.destructive;
    const button = event.currentTarget as HTMLElement;
    const toItem = (action: SecondaryViewAction) => new ContextMenuItem({
        name: action.name,
        icon: action.icon,
        destructive: isDestructive(action),
        disabled: action.loading,
        ...('childMenu' in action ? { childMenu: action.childMenu } : { action: () => action.action(button) }),
    });

    await new ContextMenu([
        actions.filter(action => !isDestructive(action)).map(toItem),
        actions.filter(isDestructive).map(toItem),
    ]).show({ button, xPlacement: 'left', yPlacement: 'bottom' });
}
