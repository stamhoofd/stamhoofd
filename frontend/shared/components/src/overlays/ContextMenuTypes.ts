import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { markRaw } from 'vue';
import type { FilterOptionVisual } from '../filters/FilterOptionVisual';

export interface ContextMenuLike {
    items: ContextMenuItem[][];
    getComponent(): ComponentWithProperties;
}

export interface ContextMenuViewState extends ContextMenuLike {
    focusElement: HTMLElement | null;
}

export class ContextMenuItem {
    name: string;
    description?: string;

    rightText: string | null = null;
    icon: string | null = null;

    /**
     * Image, initials or icon of an object such as a group, shown small on the left
     */
    visual: FilterOptionVisual | null = null;

    /**
     * URL of a square image, shown large at the right
     */
    image: string | null = null;

    /**
     * Shows a checkbox on the left if true/false.
     * You can  alter the selected value in action() to adjust it.
     */
    selected: boolean | null = null;
    disabled: boolean | string = false;
    destructive = false;

    /**
     * Called with this item as `this`. The menu closes after a leaf click;
     * return values are ignored and returned promises are not awaited by the view.
     */
    action: ((this: ContextMenuItem) => unknown | Promise<void>) | null = null;

    /**
     * Context menu to show when hovered
     */
    childMenu: ContextMenuLike | null = null;

    constructor(settings: Partial<ContextMenuItem>) {
        markRaw(this);
        Object.assign(this, settings);
    }
}
