import type { InjectionKey, Ref } from 'vue';
import { inject, provide } from 'vue';

export type MenuItemRegistration = {
    id: string;
    element: () => HTMLElement | null;
    disabled: () => boolean;
    label: () => string;
    /** The item has a checkbox or checkmark. */
    checkable: () => boolean;
    /** Identifies the item when the list renders again, e.g. after the search query changed. */
    value: () => string | undefined;
    /** True for a checkmark item that is already checked: choosing it again submits the menu. */
    submits: () => boolean;
    activate: () => void;
};

export type MenuFieldRegistration = {
    focus: () => void;
    /** Nothing left to delete with Backspace. */
    isEmpty: () => boolean;
};

export type MenuSearchRegistration = {
    isEmpty: () => boolean;
    /** The server searches the items. */
    serverSearch: () => boolean;
};

type MenuContext = {
    listId: string;
    /** Id of the selected item, or null while the field above the list has the selection. */
    activeId: Readonly<Ref<string | null>>;
    registerItem: (item: MenuItemRegistration) => () => void;
    /** Returns a function to call when the field disappears, with whether it had the focus. */
    registerField: (field: MenuFieldRegistration) => (hadFocus: boolean) => void;
    select: (id: string | null) => void;
    /** A click, Enter or space on an item: submits for a checked checkmark item, otherwise clicks the item. */
    choose: (id: string) => void;
    /** Selects the first item once the items for a new search query have rendered. */
    selectFirst: () => void;
    /** Shows a message when there are no items. */
    registerSearch: (search: MenuSearchRegistration) => () => void;
    /** Checks the selection again, e.g. after an item became disabled. */
    refresh: () => void;
};

const key: InjectionKey<MenuContext> = Symbol('STMenu');

export function provideMenu(context: MenuContext) {
    provide(key, context);
}

/** The surrounding STMenu, or null outside a menu. */
export function useMenu(): MenuContext | null {
    return inject(key, null);
}
