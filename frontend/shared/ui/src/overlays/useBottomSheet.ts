import type { InjectionKey } from 'vue';
import { inject, provide } from 'vue';

type BottomSheetContext = {
    /**
     * The next STView sizes itself to its content, up to the room the sheet has. That view passes false to the views
     * inside it, so only the outermost view of the sheet does this.
     */
    sizeView: boolean;
};

const key: InjectionKey<BottomSheetContext> = Symbol('STBottomSheet');

/** Used by STBottomSheet for its content, and by STView for the views inside it. */
export function provideBottomSheet(context: BottomSheetContext) {
    provide(key, context);
}

/** The surrounding STBottomSheet, or null outside a bottom sheet. */
export function useBottomSheet(): BottomSheetContext | null {
    return inject(key, null);
}
