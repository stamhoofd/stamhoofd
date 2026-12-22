import type { Plugin } from 'vite';

/**
 * Only for the Playwright build. With reduced motion, the app still fades views and menus. While they fade out they cover
 * the page, so a test that clicks right away has to retry. Skip those transitions when a test runs with reduced motion.
 */
const css = `
@media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
        transition-duration: 0s !important;
        transition-delay: 0s !important;
        animation-duration: 0s !important;
        animation-delay: 0s !important;
        animation-iteration-count: 1 !important;
    }
}
`;

export function reducedMotionPlugin(): Plugin {
    return {
        name: 'stamhoofd-reduced-motion',
        transformIndexHtml: () => [{ tag: 'style', children: css, injectTo: 'head' }],
    };
}
