import type { PushOptions } from '@stamhoofd/browser-navigation';
import { usePresent } from '@stamhoofd/browser-navigation';
import { loadAsyncComponent } from './AsyncComponent';

/**
 * `present`, which first loads the AsyncComponents it presents (see loadAsyncComponent), for sheets that size
 * themselves to their view: they then open at that size instead of at the size of a loading view.
 *
 * While it loads, nothing is on screen yet, so a second click would open a second sheet. Calls during that time are
 * ignored and resolve to false; a call that presents resolves to true.
 */
export function usePresentLoaded() {
    const present = usePresent();
    let loading = false;

    return async (options: PushOptions): Promise<boolean> => {
        if (loading) {
            return false;
        }
        loading = true;
        let components: PushOptions['components'];
        try {
            components = await Promise.all(options.components.map(component => loadAsyncComponent(component)));
        } finally {
            loading = false;
        }
        await present({ ...options, components });
        return true;
    };
}
