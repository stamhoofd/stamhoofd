import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import type { TranslatedString } from '@stamhoofd/structures';
import type { ErrorBox } from '../errors/ErrorBox';
import type { SecondaryViewAction } from './viewActions.ts';

/** Props for the responsive save/delete form container; button placement follows the device's platform conventions. */
export type SaveViewProps = {
    /** What the main button does. Decides its place, text, icon and color: saves by default. */
    action?: ViewAction;
    /** Other actions than saving and deleting, in the navigation bar. A SaveView has no toolbar for them, so it ignores `main`. */
    actions?: SecondaryViewAction[];
    loading?: boolean;
    loadingView?: boolean;
    errorBox?: ErrorBox | null;
    deleting?: boolean;
    disabled?: boolean;
    title?: string | TranslatedString;
    /** Always shows the title in the navigation bar, for a view without its own heading */
    showTitle?: boolean;
    /** Url of a photo to show blurred behind the whole view, with light text and buttons on top. A tiny version is enough. */
    backgroundPhoto?: string | null;
    /** The content fills the view up to its edges and never scrolls, such as an editor for a photo */
    fill?: boolean;
    /** Fades out the navigation bar and the toolbar for a moment, such as while the user moves a photo. They keep their place. */
    hideBars?: boolean;
    /** For a view that shows several steps itself: goes to the previous one. Replaces going back to the previous view. */
    back?: (() => void) | null;
    cancelText?: string | null;
    mainClass?: string;
    /** Hides the toolbar at the bottom, for a view that shows its save button somewhere else (e.g. in the actions of a PreviewPanel) */
    hideToolbar?: boolean;
};

export const SaveViewDefaults = {
    action: () => ({ type: 'save' } as const),
    actions: () => [],
    loading: false,
    loadingView: false,
    errorBox: null,
    deleting: false,
    disabled: false,
    title: '',
    showTitle: false,
    backgroundPhoto: null,
    fill: false,
    hideBars: false,
    back: null,
    cancelText: () => $t('%1Lh'),
    mainClass: '',
    hideToolbar: false,
};
