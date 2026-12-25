import type { OperatingSystem } from '@stamhoofd/web-environment/WebEnvironment';

/**
 * What the main button of a view does. The design system chooses the place, color, icon and text that go with it on each
 * platform, so a view never sets those itself.
 */
export type ViewAction
    /** Saves the changes of the view. Always reads "Opslaan", or shows a checkmark on phones: use another type for another text. */
    = | { type: 'save' }
    /** Goes to the next step of a flow, such as a checkout. Reads "Doorgaan" without a text. */
    | { type: 'next'; text?: string; count?: number }
    /** Completes a step or a whole flow with its own text, such as "Betalen". */
    | { type: 'finish'; text: string; count?: number }
    /** Sends a message. Always reads "Versturen", or shows the send icon on phones. */
    | { type: 'send' }
    /** Does something else than saving, outside a flow, such as "Exporteren". */
    | { type: 'action'; text: string }
    /** Deletes something, or does something else that is hard to undo. */
    | {
        type: 'destructive';
        text: string;
        count?: number;
        /** Keeps the button disabled for this many milliseconds, with the time left as an outline. */
        delay?: number;
    };

export type ViewActionPlacement = 'navigation-bar' | 'toolbar';

/**
 * Where the button goes. On phones and in small windows the steps of a flow keep a large button at the bottom, as the
 * checkmark in the navigation bar would read as "done". Every other action moves to the navigation bar there.
 */
export function getViewActionPlacement(action: ViewAction, compact: boolean): ViewActionPlacement {
    if (!compact || action.type === 'next' || action.type === 'finish') {
        return 'toolbar';
    }
    return 'navigation-bar';
}

export type ViewActionLook = {
    /** `icon` and `pill` are the filled buttons of the navigation bar on iOS and Android, `button` is an STButton. */
    shape: 'icon' | 'pill' | 'button';
    color: 'primary' | 'destructive';
    /** Shown instead of the text for the shape `icon`, and in front of it for a `button`. */
    icon?: string;
    /** Shown after the text. */
    suffixIcon?: string;
};

export function getViewActionLook(action: ViewAction, placement: ViewActionPlacement, os: OperatingSystem): ViewActionLook {
    const color = action.type === 'destructive' ? 'destructive' : 'primary';

    if (placement === 'navigation-bar' && (os === 'iOS' || os === 'android')) {
        if (action.type === 'save') {
            return { shape: 'icon', color, icon: 'success' };
        }
        if (action.type === 'send') {
            return { shape: 'icon', color, icon: 'send' };
        }
        return { shape: 'pill', color };
    }

    return {
        shape: 'button',
        color,
        icon: action.type === 'send' && placement === 'toolbar' ? 'send' : undefined,
        suffixIcon: action.type === 'next' ? 'arrow-right' : undefined,
    };
}
