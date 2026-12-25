<template>
    <div
        ref="stage"
        class="st-image-cropper"
        :class="{ animate, moving }"
        tabindex="0"
        role="group"
        :aria-label="label || defaultLabel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
        @keydown="onKeydown"
    >
        <div class="st-image-cropper-outside">
            <img
                :key="src"
                :src="src"
                alt=""
                draggable="false"
                :style="imageStyle"
                @load="onLoad"
                @error="emit('error')"
            >
        </div>
        <div v-if="frame" class="st-image-cropper-frame" :data-shape="shape" :style="frameStyle">
            <div class="st-image-cropper-inside">
                <img :src="src" alt="" draggable="false" :style="frameImageStyle">
                <span class="st-image-cropper-grid" aria-hidden="true" />
            </div>
            <template v-if="aspectRatio === null">
                <button
                    v-for="handle in handles"
                    :key="handle.name"
                    type="button"
                    class="st-image-cropper-handle"
                    :data-handle="handle.name"
                    :data-x="handle.x"
                    :data-y="handle.y"
                    :aria-label="handle.label"
                    @keydown.stop="onHandleKeydown($event, handle)"
                />
            </template>
        </div>
        <!-- Not a drag: the button keeps its own clicks and keys -->
        <div v-if="changed" class="st-image-cropper-reset" @pointerdown.stop @keydown.stop>
            <STButton variant="photo" data-testid="reset-crop-button" @click="reset">
                {{ resetText }}
            </STButton>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import STButton from '../actions/STButton.vue';
import { useElementSize } from '../hooks/useElementSize.ts';
import type { CropHandle, ImageCrop, ImageSize } from './imageCrop.ts';
import { changeCropRatio, getCropZoom, getLargestCrop, isSameCrop, moveCrop, resizeCrop, zoomCrop } from './imageCrop.ts';

const props = withDefaults(defineProps<{
    /** Url of the image, such as an object url of a file. */
    src: string;
    /** Width divided by height of the crop. Null: the user chooses the format with the handles on the edges. */
    aspectRatio?: number | null;
    /** `circle` shows which part is visible in a round picture. The crop itself stays a rectangle, so use it with an aspect ratio of 1. */
    shape?: 'rectangle' | 'circle';
    /** How many times smaller than the largest possible crop the user can go. */
    maxZoom?: number;
    /** Accessible name of the image. */
    label?: string;
}>(), {
    aspectRatio: null,
    shape: 'rectangle',
    maxZoom: 4,
    label: undefined,
});

/** The chosen part, in pixels of the image. Null until the image is loaded: it then becomes the largest possible crop. */
const model = defineModel<ImageCrop | null>({ default: null });

const emit = defineEmits<{
    /** The image is visible, with its size in pixels */
    load: [size: ImageSize];
    /** The browser can't show the image */
    error: [];
}>();

const $t = useTranslate();
const defaultLabel = $t('Foto bijsnijden');
const resetText = $t('Herstel');

const handles: (CropHandle & { name: string; label: string })[] = [
    { name: 'top-left', x: -1, y: -1, label: $t('Hoek linksboven') },
    { name: 'top', x: 0, y: -1, label: $t('Bovenrand') },
    { name: 'top-right', x: 1, y: -1, label: $t('Hoek rechtsboven') },
    { name: 'right', x: 1, y: 0, label: $t('Rechterrand') },
    { name: 'bottom-right', x: 1, y: 1, label: $t('Hoek rechtsonder') },
    { name: 'bottom', x: 0, y: 1, label: $t('Onderrand') },
    { name: 'bottom-left', x: -1, y: 1, label: $t('Hoek linksonder') },
    { name: 'left', x: -1, y: 0, label: $t('Linkerrand') },
];

const stage = useTemplateRef<HTMLElement>('stage');
const { width: stageWidth, height: stageHeight } = useElementSize(stage);

const imageSize = shallowRef<ImageSize | null>(null);

function onLoad(event: Event) {
    // Not the template ref: the image can finish loading right after the view closed
    const { naturalWidth: width, naturalHeight: height } = event.target as HTMLImageElement;
    if (!width || !height) {
        emit('error');
        return;
    }
    imageSize.value = { width, height };
    model.value ??= getLargestCrop(imageSize.value, props.aspectRatio);
    emit('load', imageSize.value);
}

watch(() => props.src, () => {
    imageSize.value = null;
    model.value = null;
});

watch(() => props.aspectRatio, () => {
    if (imageSize.value) {
        model.value = getLargestCrop(imageSize.value, props.aspectRatio);
    }
});

// --- What is visible: the crop fills the stage, and the image follows ---

/** Between the frame and the edge of the stage: shows that the image continues, and leaves room for the handles */
const padding = 24;
/** Above the frame: also room for the reset button, so it never covers the crop or the handle of the top edge */
const paddingTop = 56;

/** Where the image is on the stage: `scale` screen pixels for one pixel of the image */
type View = { scale: number; x: number; y: number };

function fitView(crop: ImageCrop): View {
    const scale = Math.min(
        Math.max(1, stageWidth.value - 2 * padding) / crop.width,
        Math.max(1, stageHeight.value - paddingTop - padding) / crop.height,
    );
    return {
        scale,
        x: stageWidth.value / 2 - (crop.x + crop.width / 2) * scale,
        y: (stageHeight.value + paddingTop - padding) / 2 - (crop.y + crop.height / 2) * scale,
    };
}

/**
 * While a handle moves, the image stays where it is: the edge then follows the pointer. The image only moves or shrinks as much
 * as needed to keep the frame on the stage. After releasing, the crop fills the stage again.
 */
const resizeView = shallowRef<View | null>(null);

const view = computed(() => {
    const crop = model.value;
    if (!crop || !imageSize.value || !stageWidth.value || !stageHeight.value) {
        return null;
    }
    const fitted = fitView(crop);
    const start = resizeView.value;
    if (!start) {
        return fitted;
    }

    const scale = Math.min(start.scale, fitted.scale);
    const keepOnStage = (offset: number, position: number, size: number, stageSize: number, paddingStart: number) => {
        // Shrinks around the middle of the stage
        const shrunk = stageSize / 2 - (stageSize / 2 - offset) * scale / start.scale;
        const min = paddingStart - position * scale;
        const max = stageSize - padding - (position + size) * scale;
        return Math.min(Math.max(shrunk, min), Math.max(min, max));
    };
    return {
        scale,
        x: keepOnStage(start.x, crop.x, crop.width, stageWidth.value, padding),
        y: keepOnStage(start.y, crop.y, crop.height, stageHeight.value, paddingTop),
    };
});

const frame = computed(() => {
    const crop = model.value;
    if (!view.value || !crop) {
        return null;
    }
    const { scale, x, y } = view.value;
    return { left: x + crop.x * scale, top: y + crop.y * scale, width: crop.width * scale, height: crop.height * scale };
});

function getImageStyle(left: number, top: number) {
    if (!view.value || !imageSize.value) {
        return { visibility: 'hidden' as const };
    }
    return {
        width: imageSize.value.width + 'px',
        height: imageSize.value.height + 'px',
        transform: `translate(${view.value.x - left}px, ${view.value.y - top}px) scale(${view.value.scale})`,
    };
}

// The image twice, at the same place: dark around the frame and normal inside. A dark layer around the frame would also
// darken the background of the view.
const imageStyle = computed(() => getImageStyle(0, 0));
const frameImageStyle = computed(() => getImageStyle(frame.value?.left ?? 0, frame.value?.top ?? 0));

const frameStyle = computed(() => frame.value && {
    left: frame.value.left + 'px',
    top: frame.value.top + 'px',
    width: frame.value.width + 'px',
    height: frame.value.height + 'px',
});

/** Animate single steps, such as a button. A gesture follows the fingers without delay. */
const animate = ref(false);
/** The crop is changing right now, with fingers, a mouse or a trackpad: shows the grid and hides the reset button */
const moving = ref(false);

function positionInFrame(point: { x: number; y: number }) {
    const rect = stage.value!.getBoundingClientRect();
    return {
        x: (point.x - rect.left - frame.value!.left) / frame.value!.width,
        y: (point.y - rect.top - frame.value!.top) / frame.value!.height,
    };
}

function zoomBy(factor: number, origin = { x: 0.5, y: 0.5 }) {
    if (model.value && imageSize.value) {
        model.value = zoomCrop(model.value, factor, imageSize.value, props.maxZoom, origin);
    }
}

// --- Zooming in steps: with buttons outside this component, and with the keyboard ---

const zoomStep = 1.25;
const zoom = computed(() => model.value && imageSize.value ? getCropZoom(model.value, imageSize.value) : 1);

function zoomIn() {
    animate.value = true;
    zoomBy(zoomStep);
}

function zoomOut() {
    animate.value = true;
    zoomBy(1 / zoomStep);
}

/** Changes the format at once. The user can still change it with the handles. */
function changeRatio(ratio: number) {
    if (model.value && imageSize.value) {
        animate.value = true;
        model.value = changeCropRatio(model.value, ratio, imageSize.value);
    }
}

// --- Back to the largest possible crop ---

const changed = computed(() => model.value && imageSize.value && !isSameCrop(model.value, getLargestCrop(imageSize.value, props.aspectRatio)));

function reset() {
    if (!imageSize.value) {
        return;
    }
    animate.value = true;
    model.value = getLargestCrop(imageSize.value, props.aspectRatio);
    // The button disappears: keep the keyboard focus here
    stage.value?.focus({ preventScroll: true });
}

defineExpose({
    /** The crop is changing right now: hide everything around the image, so nothing distracts from it */
    moving: computed(() => moving.value),
    zoomIn,
    zoomOut,
    changeRatio,
    canZoomIn: computed(() => zoom.value < props.maxZoom - 0.001),
    canZoomOut: computed(() => zoom.value > 1.001),
});

// --- Dragging and pinching ---

const pointers = new Map<number, { x: number; y: number }>();

type Gesture = { crop: ImageCrop; scale: number; middle: { x: number; y: number }; origin: { x: number; y: number }; distance: number; handle: CropHandle | null };
let gesture: Gesture | null = null;

function measurePointers() {
    const [a, b = a] = [...pointers.values()];
    return { middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

/** Continues from the current crop, each time a finger is added or lifted. So lifting one finger never makes the image jump. */
function startGesture(handle: CropHandle | null) {
    resizeView.value = null;
    gesture = null;
    if (pointers.size && model.value && view.value) {
        resizeView.value = handle ? view.value : null;
        const { middle, distance } = measurePointers();
        gesture = { crop: model.value, scale: view.value.scale, middle, origin: positionInFrame(middle), distance, handle };
    }
    if (!gesture) {
        moving.value = false;
    }
}

function onPointerDown(event: PointerEvent) {
    // Two fingers are enough
    if (event.button !== 0 || !model.value || pointers.size >= 2) {
        return;
    }
    stage.value!.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    animate.value = false;

    const name = (event.target as HTMLElement).dataset.handle;
    startGesture(pointers.size === 1 ? handles.find(h => h.name === name) ?? null : null);
}

function onPointerMove(event: PointerEvent) {
    if (!pointers.has(event.pointerId) || !gesture || !imageSize.value) {
        return;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    clearTimeout(wheelTimeout);
    // Not yet on pointer down: a click changes nothing
    moving.value = true;
    updateGesture(event.shiftKey);
}

/** Always from the crop at the start of the gesture, so releasing shift changes the format again */
function updateGesture(keepRatio: boolean) {
    if (!gesture || !imageSize.value) {
        return;
    }
    const { crop, scale, handle, origin } = gesture;
    const { middle, distance } = measurePointers();
    const dx = (middle.x - gesture.middle.x) / scale;
    const dy = (middle.y - gesture.middle.y) / scale;

    if (handle) {
        model.value = resizeCrop(crop, handle, dx, dy, imageSize.value, props.maxZoom, keepRatio);
    } else if (pointers.size === 1) {
        model.value = moveCrop(crop, -dx, -dy, imageSize.value);
    } else if (gesture.distance > 0 && distance > 0) {
        model.value = zoomCrop(crop, distance / gesture.distance, imageSize.value, props.maxZoom, origin, positionInFrame(middle));
    }
}

function onPointerEnd(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) {
        return;
    }
    animate.value = gesture?.handle != null;
    startGesture(null);
}

// --- Trackpad and scroll wheel ---

const listeners = new AbortController();

/** Wheel events have no end: the gesture is over when they stop */
let wheelTimeout: ReturnType<typeof setTimeout> | undefined;

function startWheel() {
    animate.value = false;
    moving.value = true;
    clearTimeout(wheelTimeout);
    wheelTimeout = setTimeout(() => {
        moving.value = false;
    }, 300);
}

function zoomWithWheel(factor: number, point: { x: number; y: number }) {
    startWheel();
    zoomBy(factor, positionInFrame(point));
}

function scrollWithWheel(dx: number, dy: number) {
    // Dragging already moves the image
    if (pointers.size || !model.value || !imageSize.value || !view.value) {
        return;
    }
    const moved = moveCrop(model.value, dx / view.value.scale, dy / view.value.scale, imageSize.value);
    if (moved.x === model.value.x && moved.y === model.value.y) {
        return;
    }
    startWheel();
    model.value = moved;
}

onMounted(() => {
    const element = stage.value!;

    // Shift also works while the pointer stands still
    for (const type of ['keydown', 'keyup'] as const) {
        window.addEventListener(type, (event) => {
            if (event.key === 'Shift' && moving.value && gesture?.handle) {
                updateGesture(type === 'keydown');
            }
        }, { signal: listeners.signal });
    }

    // A scroll moves the image. A trackpad pinch is a wheel event with ctrlKey in Chrome and Firefox.
    element.addEventListener('wheel', (event) => {
        if (!frame.value) {
            return;
        }
        event.preventDefault();
        const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 30;
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
            scrollWithWheel(event.deltaX * unit, event.deltaY * unit);
            return;
        }
        // Browsers turn a scroll with shift into a horizontal one
        const delta = (event.deltaY || event.deltaX) * unit;
        // One notch of a mouse wheel is 100 or more, a trackpad sends many small steps
        zoomWithWheel(Math.exp(-Math.min(Math.max(delta, -20), 20) / 100), { x: event.clientX, y: event.clientY });
    }, { passive: false, signal: listeners.signal });

    // Safari sends a trackpad pinch as gesture events, with the scale since the start. On iOS two fingers send them too, next to
    // the pointer events that already zoom.
    let gestureScale = 1;
    element.addEventListener('gesturestart', (event) => {
        event.preventDefault();
        gestureScale = 1;
    }, { signal: listeners.signal });
    element.addEventListener('gesturechange', (event) => {
        event.preventDefault();
        if (pointers.size || !frame.value) {
            return;
        }
        const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
        zoomWithWheel(scale / gestureScale, { x: clientX, y: clientY });
        gestureScale = scale;
    }, { signal: listeners.signal });
});

onBeforeUnmount(() => {
    listeners.abort();
    clearTimeout(wheelTimeout);
});

// --- Keyboard ---

const arrows: Record<string, { x: number; y: number }> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
};

/** The movement of an arrow key in pixels of the image: 10 pixels on the screen, or 50 with shift */
function getArrowMovement(event: KeyboardEvent) {
    const arrow = arrows[event.key];
    if (!arrow || !view.value || event.ctrlKey || event.metaKey || event.altKey) {
        return null;
    }
    event.preventDefault();
    animate.value = true;
    const distance = (event.shiftKey ? 50 : 10) / view.value.scale;
    return { x: arrow.x * distance, y: arrow.y * distance };
}

/** Moves the frame over the image */
function onKeydown(event: KeyboardEvent) {
    const movement = getArrowMovement(event);
    if (movement && model.value && imageSize.value) {
        model.value = moveCrop(model.value, movement.x, movement.y, imageSize.value);
        return;
    }
    const direction = { '+': 1, '=': 1, '-': -1 }[event.key];
    if (direction && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (direction > 0) {
            zoomIn();
        } else {
            zoomOut();
        }
    }
}

function onHandleKeydown(event: KeyboardEvent, handle: CropHandle) {
    const movement = getArrowMovement(event);
    if (movement && model.value && imageSize.value) {
        if (handle.x !== 0 && handle.y !== 0) {
            // A corner moves along the diagonal: the full distance in the direction of the arrow
            const slope = handle.x * handle.y * model.value.height / model.value.width;
            movement.x ||= movement.y / slope;
            movement.y ||= movement.x * slope;
        }
        model.value = resizeCrop(model.value, handle, movement.x, movement.y, imageSize.value, props.maxZoom);
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-image-cropper {
    position: relative;
    // Fills its container, such as the main of a view
    height: 100%;
    min-height: 160px;
    cursor: grab;
    // Every touch is ours: no scrolling, page zoom or callout of the image
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;

    &:focus {
        outline: none;
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: -2px;
    }

    &.moving {
        cursor: grabbing;
    }

    img {
        position: absolute;
        left: 0;
        top: 0;
        max-width: none;
        transform-origin: 0 0;
        pointer-events: none;
    }
}

.st-image-cropper-outside {
    position: absolute;
    inset: 0;
    // Darker, but not see-through: the background of the view only shows where there is no image.
    // The image continues outside this component, up to the edges of the view.
    filter: brightness(0.4);
    pointer-events: none;
}

// Clips the image to the frame, but not the handles
.st-image-cropper-inside {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    // Behind transparent parts: gray, so both a dark and a white logo are visible
    background: repeating-conic-gradient(#b8b8b8 0 25%, #989898 0 50%) 0 0 / 16px 16px;
}

.st-image-cropper-frame {
    position: absolute;
    box-sizing: border-box;

    &::after {
        content: '';
        position: absolute;
        inset: 0;
        border: 1px solid rgba(255, 255, 255, 0.9);
        border-radius: inherit;
        pointer-events: none;
    }

    &[data-shape='circle'] {
        border-radius: 50%;
    }
}

// Lines at one and two thirds, to compose the photo while it moves
.st-image-cropper-grid {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    opacity: 0;
    transition: opacity 0.2s;
    pointer-events: none;

    &::before,
    &::after {
        content: '';
        position: absolute;
        border: 0 solid rgba(255, 255, 255, 0.5);
    }

    &::before {
        inset: 0 33.333%;
        border-width: 0 1px;
    }

    &::after {
        inset: 33.333% 0;
        border-width: 1px 0;
    }

    .moving & {
        opacity: 1;
    }
}

// In the middle above the frame, right below the navigation bar of the view
.st-image-cropper-reset {
    position: absolute;
    left: 50%;
    top: 8px;
    transform: translateX(-50%);
    transition: opacity 0.2s;

    .moving & {
        opacity: 0;
        pointer-events: none;
    }
}

.st-image-cropper-handle {
    // The touch area: 44 px around a corner, and the full edge between the corners
    --size: 44px;
    position: absolute;
    padding: 0;
    border: 0;
    background: none;
    touch-action: none;
    width: var(--size);
    height: var(--size);

    // The visible white line, on the outside of the frame
    &::before {
        content: '';
        position: absolute;
        box-sizing: border-box;
        border: 0 solid white;
    }

    &:focus {
        outline: none;
    }

    &:focus-visible::before {
        @include focus-outline;
        @include color-on-background($color-primary, border-color);
        outline-offset: 1px;
    }

    &[data-x='-1'] {
        left: calc(var(--size) / -2);
    }

    &[data-x='1'] {
        right: calc(var(--size) / -2);
    }

    &[data-y='-1'] {
        top: calc(var(--size) / -2);
    }

    &[data-y='1'] {
        bottom: calc(var(--size) / -2);
    }

    &[data-x='0'] {
        left: calc(var(--size) / 2);
        width: calc(100% - var(--size));
        cursor: ns-resize;

        &::before {
            left: calc(50% - 10px);
            top: calc(50% - 1.5px);
            width: 20px;
            border-top-width: 3px;
        }
    }

    &[data-y='0'] {
        top: calc(var(--size) / 2);
        height: calc(100% - var(--size));
        cursor: ew-resize;

        &::before {
            top: calc(50% - 10px);
            left: calc(50% - 1.5px);
            height: 20px;
            border-left-width: 3px;
        }
    }

    &:not([data-x='0'], [data-y='0']) {
        // Above the edges
        z-index: 1;

        &::before {
            width: 20px;
            height: 20px;
        }
    }

    &[data-handle='top-left'],
    &[data-handle='bottom-right'] {
        cursor: nwse-resize;
    }

    &[data-handle='top-right'],
    &[data-handle='bottom-left'] {
        cursor: nesw-resize;
    }

    &[data-handle='top-left']::before {
        left: calc(50% - 2px);
        top: calc(50% - 2px);
        border-width: 3px 0 0 3px;
    }

    &[data-handle='top-right']::before {
        right: calc(50% - 2px);
        top: calc(50% - 2px);
        border-width: 3px 3px 0 0;
    }

    &[data-handle='bottom-right']::before {
        right: calc(50% - 2px);
        bottom: calc(50% - 2px);
        border-width: 0 3px 3px 0;
    }

    &[data-handle='bottom-left']::before {
        left: calc(50% - 2px);
        bottom: calc(50% - 2px);
        border-width: 0 0 3px 3px;
    }
}

.animate {
    img {
        transition: transform 0.2s;
    }

    > .st-image-cropper-frame {
        transition: left 0.2s, top 0.2s, width 0.2s, height 0.2s;
    }

    @media (prefers-reduced-motion: reduce) {
        img,
        > .st-image-cropper-frame {
            transition: none;
        }
    }
}
</style>
