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

/**
 * The style for the root element of a view: STView, or legacy markup with the st-view class (a loading or error view).
 * The outermost view in a bottom sheet is as high as its content, up to the room the sheet has, like in a sheet on desktop
 * (.modal-dynamic-size in @stamhoofd/scss). Its main element scrolls. A view that can hold other views also calls
 * `provideBottomSheet({ sizeView: false })`, as STView does.
 */
export function useBottomSheetViewStyle() {
    const sheet = useBottomSheet();
    if (!sheet?.sizeView) {
        return undefined;
    }
    return {
        height: 'auto',
        minHeight: '0',
        maxHeight: 'calc(var(--vh) * 100)',
        contain: 'content',
    };
}
