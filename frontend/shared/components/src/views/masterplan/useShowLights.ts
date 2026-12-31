import { onBeforeUnmount, onMounted, watch } from 'vue';

/**
 * Calls `draw` for every frame with the time in seconds, as long as `isActive` and the element is on the screen. The time stands still in
 * between, so the light continues where it was. It stays 0 for people who prefer less movement. The browser skips the frames of a
 * tab in the background.
 */
export function useShowLights(element: () => Element | null | undefined, isActive: () => boolean, draw: (seconds: number) => void) {
    let seconds = 0;
    let frame = 0;
    let previous: number | null = null;
    let onScreen = false;
    let observer: IntersectionObserver | null = null;
    let reducedMotion: MediaQueryList | null = null;

    function onFrame(now: number) {
        // Without a jump after the page was busy
        seconds += Math.min(50, now - (previous ?? now)) / 1000;
        previous = now;
        frame = requestAnimationFrame(onFrame);
        draw(seconds);
    }

    function update() {
        cancelAnimationFrame(frame);
        previous = null;
        if (reducedMotion?.matches) {
            seconds = 0;
            draw(seconds);
        } else if (onScreen) {
            frame = requestAnimationFrame(onFrame);
        }
    }

    function start() {
        const target = element();
        if (!target) {
            return;
        }
        reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotion.addEventListener('change', update);
        observer = new IntersectionObserver((entries) => {
            onScreen = entries[entries.length - 1].isIntersecting;
            update();
        });
        observer.observe(target);
    }

    function stop() {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        reducedMotion?.removeEventListener('change', update);
        observer = null;
        reducedMotion = null;
    }

    onMounted(() => watch(isActive, active => active ? start() : stop(), { immediate: true, flush: 'post' }));
    onBeforeUnmount(stop);
}
