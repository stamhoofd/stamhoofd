/**
 * Moves the stylesheets of @stamhoofd/scss after the styles of the components, as an app can load them in that
 * order. A component style that only wins because it loads later then fails the test. Returns how many moved.
 */
export function loadLegacyStylesLast(): number {
    const styles = [...document.head.querySelectorAll<HTMLStyleElement>('style[data-vite-dev-id*="/scss/"]')];
    for (const style of styles) {
        document.head.appendChild(style);
    }
    return styles.length;
}
