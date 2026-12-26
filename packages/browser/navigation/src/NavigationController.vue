<template>
    <div v-if="mainComponent" class="navigation-controller">
        <transition

            :css="false"
            @before-enter="beforeEnter"
            @before-leave="beforeLeave"
            @enter="enter"
            @leave="leave"
            @after-leave="afterLeave"
            @after-enter="afterEnter"
        >
            <FramedComponent
                :key="mainComponent.key"
                ref="child"
                :root="mainComponent"
                :custom-provide="provideForComponent(mainComponent.key)"
            />
        </transition>
    </div>
</template>

<script lang="ts">
import { computed, defineComponent, unref, type PropType } from 'vue';

import { ComponentWithProperties, type ComponentWithPropertiesType } from './ComponentWithProperties';
import FramedComponent from './FramedComponent.vue';
import { HistoryManager } from './HistoryManager';
import { navigationSizeAnimatorKey, type NavigationSizeAnimator } from './NavigationSizeAnimator.js';
import { type PopOptions } from './PopOptions';
import { type PushOptions } from './PushOptions';
import { reportNavigationException } from './utils/reportNavigationException.js';

/**
 * A stack of covering views. Pushing preserves the covered views' instances and
 * scroll positions; popping removes the top view and restores the previous one.
 * Child show/pop hooks target this stack, independently of its modal presentation.
 */
const NavigationController = defineComponent({
    name: 'NavigationController',
    components: {
        FramedComponent,
    },
    inject: {
        reactive_navigation_pop: {
            default: null,
        },
        reactive_navigation_can_pop: {
            default: false,
        },
        reactive_navigation_can_dismiss: {
            default: false,
        },
        reactive_navigationController: {
            default: null,
        },
        // Our own wrapper component, used to forward our content state to a parent controller.
        navigation_currentComponent: {
            default: null,
        },
        // Animates our size changes instead of the CSS transition, e.g. in a bottom sheet
        [navigationSizeAnimatorKey]: {
            default: null,
        },
    },
    provide() {
        let extra = {};
        if (this.animationType === 'modal') {
            extra = {
                reactive_navigation_dismiss: computed(() => this.components.length > 1 ? this.pop : unref(this.reactive_navigation_pop)),
                reactive_navigation_can_dismiss: computed(() => this.components.length > 1),
                reactive_navigation_can_pop: false,
            };
        } else {
            extra = {
                reactive_navigation_can_pop: computed(() => this.components.length > 1 || unref(this.reactive_navigation_can_pop)),
            };
        }
        return {
            reactive_navigationController: this,
            reactive_navigation_show: this.push,
            reactive_navigation_pop: computed(() => this.components.length > 1 ? this.pop : unref(this.reactive_navigation_pop)),
            // Only for the controller directly inside the container that provides it
            [navigationSizeAnimatorKey]: null,
            ...extra,
            ...(this.customProvide ?? {}),
        };
    },
    props: {
        /** Initial view when initialComponents is absent or empty; later prop changes do not reset the stack. */
        root: {
            default: null,
            type: Object as PropType<ComponentWithProperties | null>,
        },
        /** Initial bottom-to-top stack; a nonempty array takes precedence over root and only its last view is visible. */
        initialComponents: {
            default: null,
            type: Object as PropType<ComponentWithProperties[] | null>,
        },
        animationType: {
            default: 'default',
            type: String,
        },
        disableAnimations: {
            default: false,
            type: Boolean,
        },
        customProvide: {
            type: Object,
            default: null,
        },
    },
    emits: ['didPush', 'didPop', 'showDetail', 'present'] as unknown as undefined,
    data() {
        const savedInternalScrollPositions: number[] = [];
        const components: ComponentWithPropertiesType[] = [];

        return {
            components,
            mainComponent: null as ComponentWithPropertiesType | null,
            transitionName: 'none',
            nextInternalScrollPosition: 0,
            savedInternalScrollPositions,

            // Because push/pop is async, it can cause issues if we call it multiple times after each other
            // all push/pop operations should be queued
            asyncQueue: [] as (() => Promise<void>)[],
            asyncQueueRunning: false,
            cachedProvides: new Map<number, any>(),

            // Key of the current main component when it signaled that it does not have any
            // content yet (e.g. an async component that is still loading). This uses an opt-out
            // model: every component is assumed to have content unless it explicitly signals
            // otherwise. While set, we keep the size frozen instead of collapsing to the height
            // of the (empty) loading placeholder.
            contentlessMainKey: null as number | null,

            // Whether a content-height animation (triggered when async content arrives) is
            // currently running, so afterEnter does not clear the frozen size mid-animation.
            animatingContent: false,

            // Ownership token for content-height animations. Each new sizing operation (freezeSize)
            // or content animation increments it; pending animation-frame/transition callbacks
            // bail out when their captured token is no longer current, so an older animation can
            // never overwrite dimensions, clear animatingContent, or unfreeze a newer one.
            contentAnimationToken: 0,

            // Removes transition listeners and animation-frame callbacks for the current
            // content-height animation.
            contentTransitionCleanup: null as (() => void) | null,

            // How often settleSize animated on to a changed size since the last freeze. Limits the
            // animations for content that keeps changing size.
            settleAttempts: 0,

            // Stops the running animation of the size animator where it is drawn
            stopSizeAnimator: null as (() => void) | null,

            // settleSize was called while the size animator ran: settle once it is done
            settleAfterSizeAnimator: false,
        };
    },
    computed: {
        navigationController() {
            return unref(this.reactive_navigationController) as InstanceType<typeof NavigationController> | null;
        },
    },
    watch: {
        // whenever question changes, this function will run
        mainComponent(newComponent: ComponentWithPropertiesType | null, oldComponent: ComponentWithProperties) {
            // Reset the content state: the new main component is assumed to have content unless
            // it signals otherwise (which it does while mounting, before the enter animation runs).
            if (newComponent === this.root || oldComponent === null) {
                return;
            }
            this.resetContentState();

            if (!newComponent) {
                return;
            }
            this.cacheComponentProvides(newComponent);
        },
    },
    beforeMount() {
        if (this.initialComponents && this.initialComponents.length > 0) {
            this.mainComponent = this.initialComponents[this.initialComponents.length - 1];
            this.components = this.initialComponents.slice(0);

            // Update property (even if not allowed, we know, but we need to remove the references)
            // this.initialComponents.splice(0, this.initialComponents.length);
        } else {
            if (!this.root) {
                throw new Error('No root component provided for navigation controller');
            }
            this.mainComponent = this.root;
            this.components = [this.root];
        }

        for (const [index, component] of this.components.entries()) {
            this.cacheComponentProvides(component);

            if (index < this.components.length - 1) {
                HistoryManager.pushState(null, null, { adjustHistory: false });
            }
            component.assignHistoryIndex();
        }
    },
    mounted() {
        if (this.contentlessMainKey === this.mainComponent?.key) {
            // We received a setContent event before we could process it correctly (no element)
            this.setContentState(this.mainComponent, false);
        }
    },
    beforeUnmount() {
        this.cancelContentAnimation();

        // Prevent memory issues by removing all references and destroying kept alive components
        this.destroyCovered(this.components);

        this.components = [];
        this.mainComponent = null;
    },
    methods: {
        /** Destroys the views that are kept alive below another view. Vue unmounts the visible view itself. */
        destroyCovered(components: ComponentWithPropertiesType[]) {
            for (const component of components) {
                if (component.isKeptAlive && component.vnode) {
                    component.destroy(component.vnode);
                }
            }
        },
        cacheComponentProvides(newComponent: ComponentWithPropertiesType) {
            if (this.animationType === 'modal') {
                this.cachedProvides.set(newComponent.key, {
                    reactive_navigation_can_dismiss: this.components.length > 1,
                });
            } else {
                this.cachedProvides.set(newComponent.key, {
                    reactive_navigation_can_pop: this.components.length > 1 || unref(this.reactive_navigation_can_pop),
                });
            }
        },
        provideForComponent(key: number) {
            return this.cachedProvides.get(key) ?? {};
        },
        runQueue<T>(run: () => Promise<T>): Promise<T> {
            return new Promise<T>((resolve, reject) => {
                this.asyncQueue.push(async () => {
                    try {
                        const r = await run();
                        resolve(r);
                    } catch (e) {
                        reject(e);
                    }
                });
                this.runQueueIfNeeded();
            });
        },
        runQueueIfNeeded() {
            if (this.asyncQueueRunning) {
                return;
            }
            if (this.asyncQueue.length == 0) {
                return;
            }
            this.asyncQueueRunning = true;
            const next = this.asyncQueue.shift();
            if (!next) {
                this.asyncQueueRunning = false;
                this.runQueueIfNeeded();
                return;
            }

            next().catch((e) => {
                reportNavigationException('browser.navigation.queue', e);
                console.error('Error in async queue', e);
            }).finally(() => {
                this.asyncQueueRunning = false;
                this.runQueueIfNeeded();
            });
        },
        freezeSize() {
            const el = this.$el as HTMLElement;

            if (!el) {
                return;
            }

            // A new sizing operation starts: cancel any pending content-height animation so it can
            // no longer overwrite the size or unfreeze us.
            this.cancelContentAnimation();
            this.settleAttempts = 0;

            // First do reads, then writes to avoid 2 layouts
            const w = el.offsetWidth;
            const h = el.offsetHeight;

            el.style.width = w + 'px';
            el.style.height = h + 'px';
            this.setFrozenHeightVariable(h);

            const token = this.contentAnimationToken;
            // A navigation animation unfreezes (or settles) the size itself when it ends. Leave it enough time on a
            // busy device, so this does not unfreeze it halfway and make the size jump.
            setTimeout(() => {
                // Loading views and newer animations still own their freeze.
                if (token === this.contentAnimationToken && this.hasContent() && !this.animatingContent && !this.stopSizeAnimator && this.isSizeFrozen()) {
                    console.error('Navigation controller size still frozen!', this);
                    this.unfreezeSize();
                }
            }, Math.max(1_000, this.getNavigationTransitionDuration() * 2));
        },
        growSize(width: number, height: number) {
            const el = this.$el as HTMLElement;

            el.style.height = height + 'px';
            el.style.width = width + 'px';
            this.setFrozenHeightVariable(height);
        },
        unfreezeSize() {
            const el = this.$el as HTMLElement;
            el.style.width = '';
            el.style.height = '';
            this.settleAttempts = 0;
            // Intentionally keep --frozen-height: it is only read by placeholder/loading views and
            // keeping the last known height avoids a flash if such a view appears while unfrozen.
        },
        /**
         * The size this controller gets once it is unfrozen, which is where a size animation has to end.
         * Measuring the main view inside the frozen size is not enough: a view without a fixed size fills
         * the frozen width and its text wraps to it, so it measures differently than it ends up.
         *
         * Keeps the size frozen at the size that is visible right now (also halfway through a size
         * transition), so a growSize call afterwards animates from there.
         */
        measureNaturalSize() {
            const el = this.$el as HTMLElement;
            const visibleWidth = el.offsetWidth;
            const visibleHeight = el.offsetHeight;

            el.style.width = '';
            el.style.height = '';
            const width = el.offsetWidth;
            const height = el.offsetHeight;

            el.style.width = visibleWidth + 'px';
            el.style.height = visibleHeight + 'px';
            // Apply the visible size before the caller sets a new size, otherwise the transition would
            // start from the unfrozen size, which cannot be animated.
            void el.offsetHeight;

            return { width, height };
        },
        /**
         * Unfreezes once the visible size is the natural size. When the content changed while the size
         * animated (e.g. items that loaded), it animates on to the new size instead of jumping to it.
         */
        settleSize() {
            if (!this.isSizeFrozen()) {
                return;
            }
            if (this.stopSizeAnimator) {
                // The visible size is not the frozen size until the size animator is done
                this.settleAfterSizeAnimator = true;
                return;
            }
            const el = this.$el as HTMLElement;
            const { width, height } = this.measureNaturalSize();
            if (this.settleAttempts >= 3 || (Math.abs(width - el.offsetWidth) <= 1 && Math.abs(height - el.offsetHeight) <= 1)) {
                this.unfreezeSize();
                return;
            }
            this.settleAttempts++;
            this.animateToContentHeight();
        },
        /**
         * Expose the height this controller is (or was last) pinned to as a CSS variable. Inside a
         * dynamically sized container (e.g. a sheet) the global --vh resolves to the full viewport,
         * which is wrong for placeholder/loading views that want to fill the actual (much smaller)
         * size. Those views can read var(--frozen-height) instead. We use a dedicated variable
         * rather than overriding --vh, because --vh is also used for max-height caps and overriding
         * it there would clamp incoming taller views to the old height.
         */
        setFrozenHeightVariable(height: number) {
            (this.$el as HTMLElement).style.setProperty('--frozen-height', height + 'px');
        },
        isSizeFrozen() {
            const el = this.$el as HTMLElement | undefined;
            return !!el && el.style.height !== '';
        },
        hasContent() {
            return !(this.mainComponent !== null && this.contentlessMainKey === this.mainComponent.key);
        },
        cancelContentAnimation() {
            this.contentAnimationToken++;
            this.animatingContent = false;
            this.contentTransitionCleanup?.();
            this.contentTransitionCleanup = null;
            this.stopSizeAnimation();
        },
        /**
         * Animates to the given size with the size animator of the container, if it has one. Returns false when it did
         * not: the caller then sets the size itself, which the CSS transition animates.
         */
        animateSizeWithAnimator(width: number, height: number, done: () => void) {
            const animator = this[navigationSizeAnimatorKey] as NavigationSizeAnimator | null;
            if (!animator) {
                return false;
            }
            this.stopSizeAnimation();
            // The animator can call done before it returns, when the height of the container does not change
            let finished = false;
            let stop: (() => void) | null = null;
            stop = animator.animate({
                element: this.$el as HTMLElement,
                to: { width, height },
                apply: size => this.growSize(size.width, size.height),
                done: () => {
                    finished = true;
                    if (stop && this.stopSizeAnimator === stop) {
                        this.stopSizeAnimator = null;
                    }
                    done();
                    if (this.settleAfterSizeAnimator) {
                        this.settleAfterSizeAnimator = false;
                        // Same conditions as afterEnter
                        if (this.hasContent() && !this.animatingContent) {
                            this.settleSize();
                        }
                    }
                },
            });
            if (!stop) {
                return false;
            }
            if (!finished) {
                this.stopSizeAnimator = stop;
            }
            return true;
        },
        /**
         * Stops the size animator where it is drawn, which freezes the size that is visible. The caller animates on from
         * there, or a new navigation does, and settles the size itself.
         */
        stopSizeAnimation() {
            const stop = this.stopSizeAnimator;
            this.stopSizeAnimator = null;
            this.settleAfterSizeAnimator = false;
            stop?.();
        },
        /**
         * Called by a (descendant) component to signal whether it currently renders content.
         * This uses an opt-out model: components are assumed to have content unless they signal
         * otherwise. A component without content (e.g. an async component that is still loading)
         * keeps the navigation controller from collapsing its frozen height to the height of the
         * empty placeholder. Once the content arrives, the controller animates to the real height.
         */
        setContentState(component: ComponentWithProperties, hasContent: boolean) {
            // Only the main component decides whether this controller has content. Other components can also reach
            // it: a view that was pushed away before it loaded, a loading view inside a view, or a navigation
            // controller in a sheet that a modal stack inside our main component presented. Freezing for them would
            // keep the size frozen, because hasContent() only looks at the main component.
            if (this.mainComponent && this.mainComponent.key !== component.key) {
                return;
            }

            const hadContent = this.hasContent();

            if (!hasContent) {
                if (!hadContent && this.isSizeFrozen()) {
                    // Already handled
                } else {
                    // Content disappeared again before a pending resize completed. Revoke ownership
                    // immediately so that resize cannot measure or unfreeze the loading placeholder.
                    this.contentlessMainKey = component.key;

                    if (!this.isSizeFrozen()) {
                        this.freezeSize();
                    }
                }
            } else if (!hadContent) {
                this.contentlessMainKey = null;
                // Content arrived for the current main component: animate to its real height.
                this.animateToContentHeight();
            }

            // When our aggregate content state changes, forward it to a parent navigation
            // controller (if any). This way a controller that was pushed onto another controller's
            // stack while its content is still loading also keeps the outer size frozen, instead
            // of letting the outer controller collapse to the height of the empty placeholder.
            const hasContentNow = this.hasContent();
            if (hadContent !== hasContentNow) {
                this.propagateContentState(hasContentNow);
            }
        },
        propagateContentState(hasContent: boolean) {
            const parent = this.navigationController;
            const ownComponent = this.navigation_currentComponent as ComponentWithProperties | null;
            if (parent && ownComponent && typeof parent.setContentState === 'function') {
                parent.setContentState(ownComponent, hasContent);
            }
        },
        resetContentState() {
            // contentlessMainKey always refers to the (previous) main component, so a non-null value
            // means that component was contentless. When the main component changes, the new one is
            // assumed to have content until it signals otherwise, so forward that transition to a
            // parent controller. Without this, a parent stays marked contentless forever when a
            // nested controller navigates away from a still-loading view (new content is opt-out and
            // may never call setContentState(true) itself).
            const wasContentless = this.contentlessMainKey !== null;
            this.contentlessMainKey = null;
            if (wasContentless) {
                this.propagateContentState(true);
            }
        },
        /**
         * Animate the (still frozen) size towards the real height of the current main component.
         * Used when async content arrives after the enter animation already measured an empty
         * loading placeholder.
         */
        animateToContentHeight() {
            if (!this.isSizeFrozen()) {
                // Nothing was frozen (e.g. not animated): let the layout flow naturally.
                return;
            }

            // Take ownership of the sizing. Any pending callback from an earlier animation (or a
            // later freeze/animation) now has a stale token and will bail out.
            const token = ++this.contentAnimationToken;
            this.animatingContent = true;

            requestAnimationFrame(() => {
                if (token !== this.contentAnimationToken) {
                    // A newer freeze or content animation took over: do not touch the size.
                    return;
                }

                const complete = () => {
                    if (token !== this.contentAnimationToken) {
                        console.info('Animation interrupted, not unfreezing size');
                        return;
                    }
                    this.animatingContent = false;
                    if (this.hasContent()) {
                        this.settleSize();
                    }
                };

                // Continues from the size that is visible now
                this.stopSizeAnimation();
                const { width, height } = this.measureNaturalSize();
                if (!this.animateSizeWithAnimator(width, height, complete)) {
                    this.waitForSizeTransition(token, complete);
                    this.growSize(width, height);
                }
            });
        },
        waitForSizeTransition(token: number, complete: () => void) {
            const element = this.$el as HTMLElement;
            const pending = new Set<string>();
            let sawSizeTransition = false;
            let firstFrame = 0;
            let secondFrame = 0;

            const cleanup = () => {
                element.removeEventListener('transitionrun', onTransitionRun);
                element.removeEventListener('transitionend', onTransitionFinished);
                element.removeEventListener('transitioncancel', onTransitionFinished);
                cancelAnimationFrame(firstFrame);
                cancelAnimationFrame(secondFrame);
                if (this.contentTransitionCleanup === cleanup) {
                    this.contentTransitionCleanup = null;
                }
            };
            const finish = () => {
                cleanup();
                complete();
            };
            const isSizeTransition = (event: TransitionEvent) => {
                return event.target === element && (event.propertyName === 'height' || event.propertyName === 'width');
            };
            const onTransitionRun = (event: TransitionEvent) => {
                if (!isSizeTransition(event)) {
                    return;
                }
                sawSizeTransition = true;
                pending.add(event.propertyName);
            };
            const onTransitionFinished = (event: TransitionEvent) => {
                if (!isSizeTransition(event)) {
                    return;
                }
                pending.delete(event.propertyName);
                if (sawSizeTransition && pending.size === 0) {
                    finish();
                }
            };

            element.addEventListener('transitionrun', onTransitionRun);
            element.addEventListener('transitionend', onTransitionFinished);
            element.addEventListener('transitioncancel', onTransitionFinished);
            this.contentTransitionCleanup = cleanup;

            // No transition events fire when the consumer has no size transition or when the
            // measured size did not change. After two rendered frames, release immediately.
            firstFrame = requestAnimationFrame(() => {
                secondFrame = requestAnimationFrame(() => {
                    if (token === this.contentAnimationToken && !sawSizeTransition) {
                        finish();
                    }
                });
            });
        },
        /**
         * Animate the controller's height around an in-place content change (e.g. an async
         * sub-component of the current main component finished loading). Freezes the current height,
         * applies the change, then animates to the new height. Unlike the contentless mechanism this
         * does not wait for a navigation: it captures the height as it is right now.
         */
        async animateHeightChange(applyChange: () => void | Promise<void>) {
            if (!this.shouldAnimate()) {
                await applyChange();
                return;
            }
            // Capture the current height before the change is applied.
            this.freezeSize();
            await applyChange();
            // Let the new content render before measuring and animating to its height.
            await this.$nextTick();
            this.animateToContentHeight();
        },
        getInternalScrollElement(element: Element | null = null) {
            const mightBe = (element ?? this.$el as HTMLElement)?.querySelector('main');
            return mightBe ? mightBe : null;
        },
        getScrollElement(_: HTMLElement | null = null): HTMLElement {
            // Deprecated
            return document.documentElement;
        },
        shouldAnimate() {
            return !this.disableAnimations && this.$el && (this.$el as HTMLElement).offsetWidth <= 1000 && !(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        },
        getNavigationTransitionDuration() {
            const isPop = this.transitionName === 'pop' || this.transitionName === 'modal-pop';
            const property = isPop ? '--navigation-pop-transition-duration' : '--navigation-transition-duration';
            const fallback = isPop ? 250 : 300;
            const value = getComputedStyle(this.$el as HTMLElement).getPropertyValue(property).trim();

            if (value.endsWith('ms')) {
                const duration = Number.parseFloat(value);
                return Number.isFinite(duration) ? duration : fallback;
            }
            if (value.endsWith('s')) {
                const duration = Number.parseFloat(value) * 1000;
                return Number.isFinite(duration) ? duration : fallback;
            }
            return fallback;
        },
        returnToHistoryIndex() {
            const lastComponent = this.components[this.components.length - 1];
            if (lastComponent && lastComponent.hasHistoryIndex()) {
                return lastComponent.returnToHistoryIndex();
            }
            return false;
        },
        async push(options: PushOptions) {
            return await this.runQueue(async () => {
                if (options.components.length === 0) {
                    console.error('Missing component when pushing');
                    return;
                }
                (document.activeElement as any)?.blur();
                const components = options.components;
                const component = components[components.length - 1];

                // shouldAnimate: boolean | null = null, replace = 0, reverse = false, replaceWith: ComponentWithProperties[] = [], popOptions: PopOptions = {}
                const destroy = options.destroy ?? true;
                const force = options.force ?? false;
                const animated = this.shouldAnimate() ? (options.animated === undefined ? component.animated : options.animated) : false;

                let replace = options.replace ?? 0;
                if (replace > this.components.length) {
                    replace = this.components.length;
                }

                if (ComponentWithProperties.debug) console.log('Pushing new component on navigation controller: ' + component.component.name);

                if (replace > 0) {
                    // Check if we are allowed to dismiss them all.
                    // If one fails, we skip everything.
                    if (destroy && !force) {
                        for (let index = this.components.length - 1; index >= this.components.length - replace; index--) {
                            const component = this.components[index];
                            const r = await component.shouldNavigateAway();
                            if (!r) {
                                return;
                            }
                        }
                    }
                }

                if (!animated) {
                    this.cancelContentAnimation();
                    this.unfreezeSize();
                    this.transitionName = 'none';
                } else {
                    this.transitionName = this.animationType === 'modal' ? 'modal-push' : options.reverse ? 'pop' : 'push';
                }

                // Add the client height from the saved height (check pop method for information)
                // Check if we have an internal scroll position
                const internalScrollElement = this.getInternalScrollElement();
                const internalClientHeight = internalScrollElement?.clientHeight;

                // Save scroll position
                this.savedInternalScrollPositions.push((internalScrollElement?.scrollTop ?? 0) + (internalClientHeight ?? 0));
                this.nextInternalScrollPosition = 0;

                // Save width and height
                if (animated) {
                    this.freezeSize();
                }

                // Make sure the transition name changed, so wait for a rerender
                let popped: ComponentWithPropertiesType[] = [];
                let forceOneAdjust = false;
                const adjustHistory = options?.adjustHistory ?? true;

                if (replace > 0) {
                    popped = this.components.splice(this.components.length - replace, replace, ...components);

                    if (!destroy) {
                        // Stop destroy
                        for (const comp of popped) {
                            comp.keepAlive = true;
                        }
                    }

                    // Back/forward buttons won't work anymore in a reliable/predicable way
                    if (this.components.length <= components.length) {
                        const lastComponent = popped[0];
                        if (HistoryManager.active) {
                            if (lastComponent && lastComponent.hasHistoryIndex()) {
                                HistoryManager.returnToHistoryIndex(lastComponent.historyIndex!.index - 1);
                                forceOneAdjust = true;
                            } else {
                                console.log('Last removed component has no history index', popped);
                                HistoryManager.invalidateHistory();
                            }
                        }
                    } else {
                        const lastComponent = this.components[this.components.length - components.length - 1];
                        if (lastComponent && lastComponent.hasHistoryIndex()) {
                            lastComponent.returnToHistoryIndex();
                            forceOneAdjust = true;
                        } else {
                            console.log('Last visible component has no history index', lastComponent);
                            HistoryManager.invalidateHistory();
                        }
                    }
                } else {
                    this.components.push(...components);
                }

                if (this.mainComponent) {
                    // Keep the component alive while it is removed from the DOM, unless it is being replaced
                    this.mainComponent.keepAlive = !replace || !destroy;
                }

                // We can provide a back action

                for (const [index, component] of components.entries()) {
                    if (index === 0 && popped.length && adjustHistory) {
                        HistoryManager.pushState(null, async (canAnimate: boolean) => {
                            if (!this.mainComponent) {
                                console.error('Tried to pop NavigationController, but it was already unmounted');
                                return;
                            }

                            await this.push({
                                animated: animated && canAnimate,
                                replace: 1,
                                components: popped,
                                reverse: !(options.reverse ?? false),
                                adjustHistory: false,
                            });
                        }, {
                            adjustHistory: adjustHistory || forceOneAdjust,
                            invalid: options.invalidHistory ?? false,
                        });
                        forceOneAdjust = false;
                    } else {
                        HistoryManager.pushState(null, async (canAnimate: boolean) => {
                            if (!this.mainComponent) {
                                console.error('Tried to pop NavigationController, but it was already unmounted');
                                return;
                            }

                            await this.pop({ animated: animated && canAnimate });
                        }, {
                            adjustHistory: adjustHistory || forceOneAdjust,
                            invalid: options.invalidHistory ?? false,
                        });
                    }
                    forceOneAdjust = false;
                    component.assignHistoryIndex();
                }
                // }
                // else {
                //    // Todo: implement back behaviour
                //    for (const [index, component] of components.entries()) {
                //        // if (!replace || this.components.length !== components.length) {
                //        HistoryManager.pushState(undefined, (!!replace && index === 0)
                //            ? async (animated: boolean) => {
                //                // Simply pop
                //                await this.pop({ animated, count: components.length });
                //            }
                //            : null, {
                //            adjustHistory: (!!replace && index === 0), // for the first one we need to adjust the history because we returned earlier
                //            invalid: options.invalidHistory ?? false,
                //        });
                //        // }
                //        // Assign history index
                //        component.assignHistoryIndex();
                //    }
                // }

                this.mainComponent = component;
                if (destroy) {
                    // Not earlier: destroying a view also removes its history index
                    this.destroyCovered(popped);
                }
                this.$emit('didPush');

                // Await mount
                await this.$nextTick();
            });
        },
        async shouldNavigateAway(): Promise<boolean> {
            for (let index = this.components.length - 1; index >= 0; index--) {
                const component = this.components[index];
                const r = await component.shouldNavigateAway();
                if (!r) {
                    return false;
                }
            }
            return true;
        },
        popToRoot(options: PopOptions = {}) {
            options.count = this.components.length - 1;
            return this.pop(options);
        },
        getPoppableParent() {
            let prev = this.$;
            let start = this.$.parent;
            while (start) {
                if (prev.props.onPop) {
                    return prev;
                }

                prev = start;
                start = start.parent;
            }
            return null;
        },
        async pop(options: PopOptions = {}): Promise<ComponentWithProperties[] | undefined> {
            return await this.runQueue(async () => {
                (document.activeElement as any)?.blur();

                const animated = this.shouldAnimate() ? (options.animated ?? true) : false;
                const destroy = options.destroy ?? true;
                const count = options.count ?? 1;
                const force = options.force ?? false;

                if (this.components.length <= count) {
                    const parentPop = unref(this.reactive_navigation_pop) as any;

                    // Prevent multiple count pop across modal levels
                    options.count = 1;

                    if (!parentPop) {
                        console.error("Tried to pop an empty navigation controller, but couldn't find a parent to pop");
                        return;
                    }
                    return await parentPop(options);
                }

                if (count === 0) {
                    return;
                }

                if (destroy && !force) {
                    for (let index = this.components.length - 1; index >= this.components.length - count; index--) {
                        const component = this.components[index];
                        const r = await component.shouldNavigateAway();
                        if (!r) {
                            return;
                        }
                    }
                }

                if (!animated) {
                    this.cancelContentAnimation();
                    this.unfreezeSize();
                    this.transitionName = 'none';
                } else {
                    this.transitionName = this.animationType === 'modal' ? 'modal-pop' : 'pop';
                    this.freezeSize();
                }

                const popped = this.components.splice(this.components.length - count, count);

                if (!destroy) {
                    // Stop destroy
                    for (const comp of popped) {
                        comp.keepAlive = true;
                    }
                }

                // Remove the client height from the saved height (since this includes the client height so we can correct any changes in client heigth ahead of time)
                // We need this because when we set the height of the incoming view, we cannot reliably detect the maximum scroll height due some mobile browser glitches
                this.nextInternalScrollPosition = Math.max(0, (this.savedInternalScrollPositions.pop() ?? 0));

                this.mainComponent = this.components[this.components.length - 1];

                this.mainComponent.returnToHistoryIndex();

                if (destroy) {
                    this.destroyCovered(popped);
                }

                // Await mount
                await this.$nextTick();

                this.$emit('didPop');
                return popped;
            });
        },
        beforeEnter(insertedElement: Element) {
            if (this.transitionName == 'none') {
                return;
            }

            // We need to set the class already to hide the incoming element
            insertedElement.className = this.transitionName + '-enter-active ' + this.transitionName + '-enter-from';
        },
        beforeLeave(leavingElement: Element) {
            if (this.transitionName == 'none') {
                return;
            }
            // We need to set the class already to hide the incoming element
            leavingElement.className = this.transitionName + '-leave-active ';
        },
        beforeBeforeEnterAnimation() {
            if (this.mainComponent) {
                const instance: any = this.mainComponent.componentInstance();
                if (instance && instance.beforeBeforeEnterAnimation) {
                    instance.beforeBeforeEnterAnimation();
                }
            }
        },
        finishedEnterAnimation() {
            if (this.mainComponent) {
                const instance: any = this.mainComponent.componentInstance();
                if (instance && instance.finishedEnterAnimation) {
                    instance.finishedEnterAnimation();
                }
            }
        },
        enter(element: any, done: () => void) {
            if (this.transitionName === 'none') {
                const internal = this.getInternalScrollElement(element);
                if (internal) {
                    internal.scrollTop = Math.max(0, this.nextInternalScrollPosition - internal.clientHeight);
                }

                done();
                return;
            }

            // Allow scrollTop override in a specified handler
            // Call before
            // if (this.mainComponent) {
            //     const instance: any = this.mainComponent.componentInstance()
            //     if (instance && instance.beforeBeforeEnterAnimation) {
            //         instance.beforeBeforeEnterAnimation()
            //     }
            // }

            requestAnimationFrame(() => {
                // First group all the reads before making layout changes

                // The leaving view is positioned absolutely, so this is the size of the entering view
                let size: { width: number; height: number } | null = null;
                if (this.hasContent()) {
                    this.stopSizeAnimation();
                    size = this.measureNaturalSize();
                }

                const internal = this.getInternalScrollElement(element);
                let nextInternal = this.nextInternalScrollPosition;
                if (internal) {
                    nextInternal = Math.max(0, this.nextInternalScrollPosition - internal.clientHeight);
                    const scrollOuterHeight = this.getScrollOuterHeight(internal);
                    const h = internal.scrollHeight;

                    if (nextInternal > h - scrollOuterHeight) {
                        nextInternal = Math.max(0, h - scrollOuterHeight);
                    }
                }

                // Prepare animation
                const childElement = element.firstElementChild as HTMLElement;

                const transitionDuration = this.getNavigationTransitionDuration();

                // Layout changes

                if (this.transitionName == 'push' || this.transitionName == 'pop' || this.transitionName == 'modal-push') {
                    childElement.style.willChange = 'transform';
                }

                if (internal) {
                    internal.style.willChange = 'scroll-position';
                }

                // Lock position if needed
                // This happens before the beforeLeave animation frame!
                // When the incoming main component signaled that it has no content yet (e.g. an
                // async component that is still loading), we keep the previous (frozen) size
                // instead of collapsing to the height of the empty placeholder. The size will be
                // animated to the real height once the content arrives (see setContentState).
                // afterEnter settles the size, or the size animator once it is done
                if (size && !this.animateSizeWithAnimator(size.width, size.height, () => {})) {
                    this.growSize(size.width, size.height);
                }

                // Disable scroll during animation (this is to fix overflow elements)
                // We can only allow scroll during transitions when all browser support overflow: clip, which they don't atm
                // This sometimes doesn't work on iOS Safari on body due to a bug
                requestAnimationFrame(() => {
                    // Wait and execute immediately after beforeLeave's animation frame
                    // Let the OS rerender once so all the positions are okay after dom insertion
                    if (internal) {
                        internal.scrollTop = nextInternal;
                    }

                    // We've reached our initial positioning and can start our animation
                    element.className = this.transitionName + '-enter-active ' + this.transitionName + '-enter-to';

                    setTimeout(() => {
                        element.style.willChange = '';
                        childElement.style.willChange = '';
                        if (internal) {
                            internal.style.willChange = '';
                        }

                        done();
                    }, transitionDuration + 25);
                });
            });
        },
        getScrollOuterHeight(scrollElement: HTMLElement) {
            let h = scrollElement.clientHeight;
            if (scrollElement === document.documentElement) {
                // Fix viewport glitch
                const w = window as any;
                if (w.visualViewport) {
                    h = w.visualViewport.height;
                }
            }
            return h;
        },
        leave(element: any, done: () => void) {
            if (this.transitionName == 'none') {
                done();
                return;
            }

            // Prepare animation
            const childElement = element.firstElementChild as HTMLElement;
            childElement.style.willChange = 'transform';

            const transitionDuration = this.getNavigationTransitionDuration();

            // This animation frame is super important to prevent flickering on Safari and Webkit!
            // This is also one of the reasons why we cannot use the default Vue class additions
            // We do this to improve the timing of the classes and scroll positions
            requestAnimationFrame(() => {
                // Prevent blinking due to slow rerender after scrollTop changes
                // Create a clone and offset the clone first. After that, adjust the scroll position
                const h = (this.$el as HTMLElement).offsetHeight;
                const w = (this.$el as HTMLElement).offsetWidth;
                const height = h + 'px';
                const width = w + 'px';

                // Setting the class has to happen in one go.
                // First we need to make our element fixed / absolute positioned, and pinned to all the edges
                // In the same frame, we need to update the scroll position.
                // If we switch the ordering, this won't work!
                element.className = this.transitionName + '-leave-active ' + this.transitionName + '-leave-from';

                element.style.top = '0px';
                element.style.height = height;
                element.style.width = width;

                element.style.bottom = 'auto';
                element.style.overflow = 'hidden';

                // Now scroll!
                childElement.style.overflow = 'hidden';
                childElement.style.height = height;
                childElement.style.width = width;

                // childElement.scrollTop = current;

                requestAnimationFrame(() => {
                    // We've reached our initial positioning and can start our animation
                    element.className = this.transitionName + '-leave-active ' + this.transitionName + '-leave-to';

                    setTimeout(() => {
                        element.style.overflow = '';
                        element.style.top = '';
                        element.style.height = '';
                        element.style.bottom = '';
                        childElement.style.overflow = '';
                        childElement.style.willChange = '';
                        done();
                    }, transitionDuration + 25);
                });
            });
        },
        afterLeave(element: any) {
            if (this.transitionName == 'none') {
                return;
            }

            element.className = '';
        },
        /**
         * Not called when a newer push or pop interrupts the enter animation: that navigation already froze
         * (animated) or unfroze (not animated) the size, and its own enter animation settles it.
         */
        afterEnter(element: any) {
            if (this.transitionName == 'none') {
                return;
            }
            element.className = '';

            // Keep the size frozen while the main component has no content yet, or while a
            // content-height animation is still running. unfreezeSize will be called once the
            // content arrives (see setContentState / animateToContentHeight).
            if (!this.hasContent() || this.animatingContent) {
                return;
            }
            this.settleSize();
        },
    },
});
export default NavigationController;

export function wrapWithNavigationController(component: ComponentWithProperties) {
    if (component.component === NavigationController) {
        return component;
    }
    return new ComponentWithProperties(NavigationController, {
        root: component,
    });
}
</script>

<style lang="scss">
.navigation-controller {
    // Scrolling should happen inside the children!
    overflow: visible;
    position: relative;

    > div {
        //width: fit-content;
        //height: fit-content;
    }

    > .modal {
        &-push {
            &-enter-from,
            &-enter-active {
                position: relative;
                z-index: 100;

                & > div {
                    min-height: 100vh;
                    min-height: calc(var(--vh, 1vh) * 100);
                    background: white;
                    background: var(--color-white, white);

                    will-change: transform;

                    transition: transform var(--navigation-transition-duration, 300ms) cubic-bezier(0.0, 0.0, 0.2, 1);
                    transform: translateY(100vh);
                }
            }

            &-leave-from,
            &-leave-active {
                position: absolute;
                pointer-events: none;

                // During leave animation, the div inside this container will transition to the left, causing scroll offsets
                // We'll need to ignore these
                //overflow: hidden !important;
                top: 0px;
                left: 0px;
                right: 0px;
                bottom: 0px;
                contain: strict;

                // Darkness in sync with enter animation
                transition: filter var(--navigation-transition-duration, 300ms);

                & > div {
                    //overflow: hidden !important;
                    width: 100%;
                    height: 100%;
                }
            }

            &-enter-to {
                & > div {
                    transform: translateY(0);
                }
            }

            &-leave-to {
                filter: brightness(80%);
            }
        }

        &-pop {
            &-leave-active {
                & > div {
                    transition: transform var(--navigation-pop-transition-duration, 250ms) cubic-bezier(0.4, 0.0, 1, 1);
                }
            }

            &-leave-from,
            &-leave-active {
                position: absolute;
                z-index: 10000;
                pointer-events: none;

                // During leave animation, the div inside this container will transition to the left, causing scroll offsets
                // We'll need to ignore these
                //overflow: hidden !important;
                top: 0px;
                left: 0px;
                right: 0px;
                bottom: 0px;

                & > div {
                    //overflow: hidden !important;
                    background: white;
                    background: var(--color-white, white);
                    width: 100%;
                    height: 100%;
                }
            }

            &-enter-from,
            &-enter-active {
                position: relative;
            }

            &-leave-to {
                & > div {
                    transform: translateY(100vh);
                }
            }
        }
    }

    > .push {
        &-enter-active {
            user-select: none;

            & > div {
                transition: transform var(--navigation-transition-duration, 300ms);
            }
        }

        &-leave-active {
            user-select: none;

            // Darkness in sync with enter animation
            transition: filter var(--navigation-transition-duration, 300ms);

            & > div {
                transition: transform var(--navigation-transition-duration, 300ms);
            }
        }

        &-enter-from,
        &-enter-active {
            position: relative;
            z-index: 1000;

            // While the size animates from a taller previous view, the new view covers the full height of the
            // controller, so the previous view does not show below it. The percentage only applies while the
            // size is frozen, so it does not change the measured size of the view.
            display: flex;
            flex-direction: column;
            min-height: 100%;

            & > div {
                will-change: transform;
                flex: 1 0 auto;
                background: var(--color-current-background, var(--color-background, white));
            }
        }

        &-leave-from,
        &-leave-active {
            position: absolute;
            pointer-events: none;

            // During leave animation, the div inside this container will transition to the left, causing scroll offsets
            // We'll need to ignore these
            //overflow: hidden !important;
            top: 0px;
            left: 0px;
            right: 0px;
            bottom: 0px;
            will-change: filter;
            contain: strict;

            // Top, left and bottom will get adjusted

            & > div {
                //overflow: hidden !important;
                width: 100%;
                height: 100%;
                contain: strict;
                will-change: transform;
            }
        }

        &-leave-to /* .fade-leave-active below version 2.1.8 */ {
            filter: brightness(80%);
        }

        /*&-enter-from, &-leave-to {
            opacity: 0;
        }*/

        &-enter-from {
            & > div {
                transform: translateX(100%);

                // RTL support
                transform: translateX(calc(100% * var(--direction-scale-x, 1)));
            }
        }

        &-leave-to {
            & > div {
                transform: translateX(-40%);

                // RTL support
                transform: translateX(calc(-40% * var(--direction-scale-x, 1)));
            }
        }
    }

    > .pop {
         &-enter-active {
            user-select: none;

            // Opacity in sync with leave
            transition: filter var(--navigation-pop-transition-duration, 250ms);

            & > div {
                transition: transform var(--navigation-pop-transition-duration, 250ms);
            }
        }

        &-leave-active {
            user-select: none;

            & > div {
                transition: transform var(--navigation-pop-transition-duration, 250ms);
            }
        }

        &-enter-from,
        &-enter-active {
            position: relative;

            & > div {
                will-change: transform;
            }
        }

        &-leave-from,
        &-leave-active {
            position: absolute;
            pointer-events: none;
            //overflow: hidden !important;
            top: 0px;
            left: 0px;
            right: 0px;
            bottom: 0px;
            z-index: 1000;

            contain: strict;

            & > div {
                //overflow: hidden !important;
                width: 100%;
                height: 100%;
                will-change: transform;
                contain: strict;
                // The view that slides away covers the view below it, also below its own content
                background: var(--color-current-background, var(--color-background, white));
            }
        }

        &-enter-from/*, &-leave-to *//* .fade-leave-active below version 2.1.8 */ {
            filter: brightness(80%);
        }

        &-enter-from {
            & > div {
                transform: translateX(-40%);

                // RTL support
                transform: translateX(calc(-40% * var(--direction-scale-x, 1)));
            }
        }

        &-leave-to {
            & > div {
                transform: translateX(100%);

                // RTL support
                transform: translateX(calc(100% * var(--direction-scale-x, 1)));
            }
        }
    }
}
</style>
