import { usePresentLoaded } from '#containers/usePresentLoaded.ts';
import { createPositionableSheet } from '@stamhoofd/ui/overlays/usePositionableSheet.ts';

/**
 * `usePositionableSheet` of `@stamhoofd/ui`, which first loads an AsyncComponent, so the sheet opens at the size of its
 * view instead of at the size of a loading view. Resolves to false when it ignored the call because the previous sheet
 * is still loading (see usePresentLoaded).
 */
export function usePositionableSheet() {
    return createPositionableSheet(usePresentLoaded());
}
