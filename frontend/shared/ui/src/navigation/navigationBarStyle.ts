import { useIsMobile, useIsPhone, useOS } from '@stamhoofd/web-environment/WebEnvironment';

export type NavigationBarStyle = 'iOS' | 'android' | 'desktop';

/**
 * The platform whose conventions a navigation bar follows: which side the close button is on, and the look of its
 * buttons. A small window on the web has as little room as a phone and follows Android. Larger windows on the web keep
 * the text of the back button, which is easier to click with a mouse than only an arrow.
 */
export function useNavigationBarStyle(): NavigationBarStyle {
    const os = useOS();
    if (os === 'iOS' || os === 'android') {
        return os;
    }
    return useIsMobile() || useIsPhone() ? 'android' : 'desktop';
}
