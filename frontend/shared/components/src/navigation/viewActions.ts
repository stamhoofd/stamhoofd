import type { ViewActionIcon } from '@stamhoofd/ui/actions/viewAction';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { useIsMobile, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';

type BaseViewAction = {
    /** Text of the button or menu item. The tooltip and accessible name of an icon. */
    name: string;
    enabled?: boolean;
    loading?: boolean;
    /** Gets the pressed button, or the menu button for an action in the menu, so it can open a menu there. */
    action: (button: HTMLElement) => unknown;
};

/** An action on the subject of a view, next to the main button of a SaveView. */
export type SecondaryViewAction = BaseViewAction & ({
    /** What the user opened the view for, such as marking a transfer as paid or reviewing a notification: a button with text at the bottom. At most one per view. */
    placement: 'main';
    icon?: ViewActionIcon;
    testId?: string;
} | {
    /** Often used, with an icon that is clear without text. At most three per view. */
    placement: 'icon';
    icon: string;
    testId?: string;
} | {
    /** Everything else, in the menu with more actions. */
    placement?: 'menu';
    icon: string;
    /** Red, and in the last group of the menu. */
    destructive?: boolean;
});

/** Divides the actions of a view over its bars. On phones the toolbar at the bottom replaces the navigation bar. */
export function useViewActions(actions: MaybeRefOrGetter<SecondaryViewAction[]>, hasToolbar: MaybeRefOrGetter<boolean>) {
    const compact = useIsMobile() || useIsPhone();
    const enabled = computed(() => toValue(actions).filter(action => action.enabled !== false));

    const main = computed(() => enabled.value.find(action => action.placement === 'main'));
    const icons = computed(() => enabled.value.filter(action => action.placement === 'icon'));
    const menu = computed(() => enabled.value.filter(action => action.placement === undefined || action.placement === 'menu'));

    // A toolbar with only the menu button takes room without making anything easier to reach
    const inToolbar = computed(() => compact && toValue(hasToolbar) && (main.value !== undefined || icons.value.length > 0));

    return { compact, main, icons, menu, inToolbar };
}

/** Opens the menu with the other actions of a view, with the destructive ones in the last group. */
export async function showViewActionsMenu(actions: SecondaryViewAction[], event: MouseEvent, placement: { xPlacement: 'left' | 'right'; yPlacement: 'top' | 'bottom' }) {
    const isDestructive = (action: SecondaryViewAction) => 'destructive' in action && !!action.destructive;
    const button = event.currentTarget as HTMLElement;
    const toItem = (action: SecondaryViewAction) => new ContextMenuItem({
        name: action.name,
        icon: action.icon,
        destructive: isDestructive(action),
        disabled: action.loading,
        action: () => action.action(button),
    });

    await new ContextMenu([
        actions.filter(action => !isDestructive(action)).map(toItem),
        actions.filter(isDestructive).map(toItem),
    ]).show({ button, ...placement });
}
