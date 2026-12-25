/**
 * The icons a view can add to the text of its main button. A fixed list, so the same action looks the same everywhere: only
 * add one for an action that is not here yet. The types `next` and `send` always have their own icon.
 */
export type ViewActionIcon = 'basket' | 'calculator' | 'card' | 'copy' | 'download' | 'edit' | 'lock' | 'send' | 'success' | 'sync' | 'trash' | 'undo';

/**
 * What the main button of a view does. The design system chooses the place, color and shape that go with it on each
 * platform, and whether there is room for the icon, so a view never sets those itself.
 */
export type ViewAction
    /** Saves the changes of the view. Always reads "Opslaan", or shows a checkmark on phones: use another type for another text. */
    = | { type: 'save'; icon?: ViewActionIcon }
    /**
     * Goes to the next step of a flow, such as a checkout. Reads "Doorgaan" without a text. Set `last` when it is our last
     * step and the flow continues somewhere else, such as on another website.
     */
    | { type: 'next'; text?: string; count?: number; last?: boolean }
    /** Completes the last step of a flow with its own text, such as "Betalen". */
    | { type: 'finish'; text: string; icon?: ViewActionIcon; count?: number }
    /** Sends what the view contains, such as a message. Always reads "Versturen", or shows the send icon on phones. */
    | { type: 'send' }
    /** Does something else than saving, outside a flow, such as "Exporteren". */
    | { type: 'action'; text: string; icon?: ViewActionIcon }
    /** Does something that is hard to undo after filling in a form, such as a refund. */
    | { type: 'destructive'; text: string; icon?: ViewActionIcon }
    /**
     * A last check before something that cannot be undone, such as sending a message or deleting a member. Use another type
     * when the user first has to put something together, such as the columns of an export.
     */
    | {
        type: 'confirm';
        text: string;
        destructive?: boolean;
        icon?: ViewActionIcon;
        count?: number;
        /** Keeps the button disabled for this many milliseconds, with the time left as an outline. */
        delay?: number;
    };

export type ViewActionPlacement = 'navigation-bar' | 'toolbar';

/**
 * Where the button goes. On phones and in small windows the steps of a flow keep a large button at the bottom, as the
 * checkmark in the navigation bar would read as "done", and so does a confirmation, like the buttons of a dialog. Every
 * other action moves to the navigation bar there.
 */
export function getViewActionPlacement(action: ViewAction, compact: boolean): ViewActionPlacement {
    if (!compact || action.type === 'next' || action.type === 'finish' || action.type === 'confirm') {
        return 'toolbar';
    }
    return 'navigation-bar';
}

/** Whether the action is hard to undo: the button is red, and has a cancel button next to it on desktop. */
export function isDestructiveViewAction(action: ViewAction): boolean {
    return action.type === 'destructive' || (action.type === 'confirm' && !!action.destructive);
}

export type ViewActionLook = {
    /** `icon` and `pill` are the filled buttons of the navigation bar, `button` is an STButton in the toolbar. */
    shape: 'icon' | 'pill' | 'button';
    color: 'primary' | 'destructive';
    /** Shown instead of the text for the shape `icon`, and in front of it for the others. */
    icon?: string;
    /** Shown after the text. */
    suffixIcon?: string;
};

export function getViewActionLook(action: ViewAction, placement: ViewActionPlacement): ViewActionLook {
    const color = isDestructiveViewAction(action) ? 'destructive' : 'primary';
    const icon = action.type === 'send' ? 'send' : ('icon' in action ? action.icon : undefined);

    if (placement === 'navigation-bar') {
        if (action.type === 'save') {
            return { shape: 'icon', color, icon: 'success' };
        }
        return { shape: action.type === 'send' ? 'icon' : 'pill', color, icon };
    }

    return {
        shape: 'button',
        color,
        icon,
        suffixIcon: action.type === 'next' ? 'arrow-right' : undefined,
    };
}
