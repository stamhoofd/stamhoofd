/**
 * Key under which a container provides a `NavigationSizeAnimator` to the navigation controller directly inside it. That
 * controller provides `null` again, so nested controllers keep their CSS transition.
 */
export const navigationSizeAnimatorKey = 'navigation_sizeAnimator';

export type NavigationSize = { width: number; height: number };

/**
 * Animates the size changes of a navigation controller instead of a CSS transition of its `width` and `height`, which
 * lays out the page in every frame. A bottom sheet moves itself with a transform instead, which the browser runs off the
 * main thread.
 */
export type NavigationSizeAnimator = {
    /**
     * Animates `element` (the navigation controller, frozen at the size that is visible now) to `to`. `apply` sets a
     * frozen size on the controller. Calls `done` once the controller is at `to`.
     *
     * Returns a function that stops the animation where it is drawn: it applies the size that is visible at that moment,
     * and `done` is not called. Returns `null` when it cannot animate this element: the controller then sets the size
     * itself, without animation unless the container gives it a CSS transition. `done` can be called before `animate`
     * returns, when the size of the container does not change.
     */
    animate(options: {
        element: HTMLElement;
        to: NavigationSize;
        apply: (size: NavigationSize) => void;
        done: () => void;
    }): (() => void) | null;
};
