<template>
    <div class="seating-masterplan-box" data-testid="seating-masterplan">
        <STTabs v-if="readonly" :model-value="atOwnSeats" :items="[false, true]" :labels="[$t('%acW'), ownSeatsLabel]" :label="$t('%aiU')" @update:model-value="showPart" @reselect="showPart" />
        <STTabs v-else-if="scene.zones.length > 1" :model-value="activeZone" :items="zoneItems" :labels="zoneLabels" :label="$t('%aiU')" @update:model-value="showZone($event)" @reselect="showZone($event)">
            <template #suffix="{ item }">
                <span v-if="item !== null" class="free-count">{{ freeCounts.get(item) }}</span>
            </template>
        </STTabs>

        <div ref="view" class="view" :class="{ dragging, pointing: !!hovered || hoveredZone !== null }">
            <!-- The show lights shine on the figures and stay below the seats and texts, that are not drawn again for every movement of the light -->
            <template v-if="hasLights">
                <canvas ref="figures-canvas" aria-hidden="true" />
                <canvas ref="lights-canvas" aria-hidden="true" data-testid="show-lights" />
            </template>
            <!-- A tap already chose a seat on pointerup. Without prevent the browser also sends a click, that lands on a dialog that just opened. -->
            <canvas
                ref="canvas"
                role="img"
                :aria-label="$t('%afQ')"
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="onPointerUp"
                @pointercancel="onPointerUp"
                @pointerleave="onPointerLeave"
                @touchstart.stop
                @touchmove.stop.prevent
                @touchend.prevent
            />

            <button
                v-for="(landmark, index) of landmarks"
                :key="index"
                ref="arrows"
                type="button"
                class="landmark-arrow"
                data-testid="landmark-arrow"
                @click="showZone(null)"
            >
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.5V3M3.5 7.2 8 2.7l4.5 4.5" /></svg>
                <span>{{ landmark.text }}</span>
            </button>

            <div v-if="!readonly" ref="legend" class="legend" :class="{ closed: !showLegend }">
                <div class="legend-box">
                    <div class="legend-content" :inert="!showLegend">
                        <SeatCategoryLegend floating :show-occupied="hasOccupiedSeats" :show-scanned="hasScannedSeats" :seating-plan="seatingPlan" :admin="admin" :get-extra-cost="getExtraCost" />
                        <STButton v-tooltip="$t('%acY')" variant="icon" size="small" icon="close-filled" class="close-legend" :label="$t('%acY')" data-testid="close-legend-button" @click="toggleLegend(false)" />
                    </div>
                    <STButton v-tooltip="$t('%agw')" variant="icon" icon="info-circle" class="open-legend" :label="$t('%agw')" :disabled="showLegend" data-testid="open-legend-button" @click="toggleLegend(true)" />
                </div>
            </div>

            <div ref="zoom-buttons" class="zoom-buttons">
                <STButton v-tooltip="$t('%aPA')" variant="icon" icon="zoom-in" :label="$t('%aPA')" @click="zoomBy(1.6)" />
                <STButton v-tooltip="$t('%aRY')" variant="icon" icon="zoom-out" :label="$t('%aRY')" @click="zoomBy(1 / 1.6)" />
            </div>

            <div v-if="hovered" class="seat-tooltip" :style="{ transform: `translate(${hovered.x}px, ${hovered.y}px) translate(-50%, ${hovered.below ? 0 : -100}%)` }">
                {{ hovered.text }}
            </div>

            <span v-for="name of colorNames" :key="name" ref="probes" class="probe" :class="name" />
            <span v-for="color of categoryColors" :key="color" ref="category-probes" class="probe category" :style="{ '--color': color }" />
        </div>
    </div>
</template>

<script lang="ts" setup>
import type { SeatingMasterplan, SeatingMasterplanElement, SeatingPlan } from '@stamhoofd/structures';
import type { SeatMarkings } from '@stamhoofd/structures';
import { ReservedSeat, SeatingMasterplanElementType, SeatingMasterplanLabelVisibility } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STTabs from '@stamhoofd/ui/navigation/STTabs.vue';
import { Colors } from '@stamhoofd/utility';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';

import type { Camera, Point } from './camera.ts';
import { addRoundedRect } from './addRoundedRect.ts';
import { closestAngle, ease, interpolateCamera, rotate } from './camera.ts';
import { getFigureMatrix, getFigurePath, getFontSize, getIconShare, getLinePoints, getLineWidth, getSignColor, getSignScale, getUprightAngle, isFilled, isSign, splitLayers } from './figures.ts';
import SeatCategoryLegend from '../SeatCategoryLegend.vue';
import { getCorners, getElementBox, getNumberScale, getSeatCorners, toDegrees, toPath, toRadians } from './geometry.ts';
import { getSvgIconUrl } from './getSvgIconUrl.ts';
import { placeAtEdge } from './placeAtEdge.ts';
import type { MasterplanLabel, PlacedLabel, Rect } from './placeLabels.ts';
import { getBoundingRect, overlaps, placeLabels, placeZoneNames } from './placeLabels.ts';
import { getSeatLabel } from '../../helpers/seatSelectionText.ts';
import { getSeatMarkingName, seatMarkingDrawings } from './masterplanIcons.ts';
import type { SceneRow, SceneSeat, SceneZone } from './scene.ts';
import { getBackgroundColor, invertImage } from './invertImage.ts';
import { getElementColor, getOutlineColor, getThemeColor, tableColor, useDarkMode } from './themeColor.ts';
import { buildScene, seatKey } from './scene.ts';
import { getBeamColors, getBeamPath, getBeams } from './showLights.ts';
import { useShowLights } from './useShowLights.ts';

const props = withDefaults(defineProps<{
    admin?: boolean;
    seatingPlan: SeatingPlan;
    masterplan: SeatingMasterplan;
    amount?: number | null;
    seats?: ReservedSeat[];
    reservedSeats?: ReservedSeat[];
    /** Taken by the customer in another item of the cart, or scanned in the occupancy */
    highlightSeats?: ReservedSeat[];
    /** Without it and without `onClickSeat`, the plan only shows where `seats` are, such as for a ticket */
    setSeats?: ((seats: ReservedSeat[]) => void) | null;
    /** For the occupancy: every seat can be clicked, also when it is occupied, and nothing is chosen */
    onClickSeat?: ((seat: ReservedSeat) => void) | null;
    onHoverSeat?: ((seat: ReservedSeat) => void) | null;
    /** What is charged for a category with the given extra price, when that is not the full price. No price is shown for 0. */
    getExtraCost?: (price: number) => number;
}>(), {
    admin: false,
    amount: null,
    seats: () => [],
    reservedSeats: () => [],
    highlightSeats: () => [],
    setSeats: null,
    onClickSeat: null,
    onHoverSeat: null,
    getExtraCost: (price: number) => price,
});

const ownSeatsLabel = computed(() => {
    if (props.admin) {
        return props.seats.length > 1 ? $t('%sB') : $t('%sA');
    }
    return props.seats.length > 1 ? $t('%kS') : $t('%agY');
});

/** Width of a seat on the screen, in pixels, from which its number is shown and it can be chosen */
const selectableSeatSize = 15;
/** The seats of a zone that is drawn small, or with a lot of space between its seats, can be chosen too */
const getMaxScale = () => Math.max(2, 34 / seatSize.value);
const seatIconPaths = new Map<SeatMarkings, Path2D>();
/** By the svg and its color. Null when it is not loaded yet. */
const iconImages = new Map<string, HTMLImageElement | null>();
const font = 'Metropolis, sans-serif';

const view = useTemplateRef<HTMLDivElement>('view');
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
/** Only with show lights */
const figuresCanvas = useTemplateRef<HTMLCanvasElement>('figures-canvas');
const lightsCanvas = useTemplateRef<HTMLCanvasElement>('lights-canvas');
const arrows = useTemplateRef<HTMLButtonElement[]>('arrows');
const probes = useTemplateRef<HTMLSpanElement[]>('probes');
const categoryProbes = useTemplateRef<HTMLSpanElement[]>('category-probes');
const legend = useTemplateRef<HTMLDivElement>('legend');
const zoomButtons = useTemplateRef<HTMLDivElement>('zoom-buttons');
const readonly = computed(() => !props.setSeats && !props.onClickSeat);

const scene = computed(() => buildScene(props.seatingPlan, props.masterplan));
/** The size of most seats, because every zone can have its own */
const seatSize = computed(() => {
    const widths = scene.value.seats.map(s => Math.min(s.width, s.height)).sort((a, b) => a - b);
    return widths[Math.floor(widths.length / 2)] ?? 28;
});
const selectedKeys = computed(() => new Set(props.seats.map(s => seatKey(s.section, s.row, s.seat))));
const reservedKeys = computed(() => new Set(props.reservedSeats.map(s => seatKey(s.section, s.row, s.seat))));
const highlightedKeys = computed(() => new Set(props.highlightSeats.map(s => seatKey(s.section, s.row, s.seat))));
const visibleElements = computed(() => props.masterplan.elements.filter(e => !e.onlyInEditor));
const layers = computed(() => splitLayers(visibleElements.value));
const hasLights = computed(() => layers.value.lights.length > 0);
/** Without the show lights: these are only a decoration, so nothing makes room for them */
const elements = computed(() => visibleElements.value.filter(e => e.type !== SeatingMasterplanElementType.ShowLights));
/** The ones that move away from the seats. A fixed text is a part of the drawing. */
const allLabels = computed(() => elements.value.filter(e => e.label.length > 0 && (!e.fixed || e.landmark)).map((e): MasterplanLabel => {
    const zoomedIn = e.labelVisibility === SeatingMasterplanLabelVisibility.ZoomedIn;
    return { element: e, text: e.label.toString(), x: e.x, y: e.y, landmark: e.landmark, below: 0, zoomedIn, priority: e.landmark ? 2 : (zoomedIn ? 0 : 1) };
}));
const categoryColors = computed(() => [...new Set(scene.value.seats.map(s => s.color).filter(c => !!c))]);
const landmarks = computed(() => allLabels.value.filter(l => l.landmark));

function isOccupied(seat: SceneSeat) {
    return !readonly.value && (reservedKeys.value.has(seat.key) || (!props.admin && seat.adminOnly));
}

/** Also seats that only administrators can choose */
const hasOccupiedSeats = computed(() => scene.value.seats.some(isOccupied));
const hasScannedSeats = computed(() => !!props.onClickSeat && scene.value.seats.some(s => isOccupied(s) && highlightedKeys.value.has(s.key)));

// -- Zones

const activeZone = ref<string | null>(null);
const zoneItems = computed(() => [null, ...scene.value.zones.map(z => z.name)]);
const zoneLabels = computed(() => [$t('%acW'), ...scene.value.zones.map(z => z.name)]);
const freeCounts = computed(() => new Map(scene.value.zones.map(z => [z.name, z.seats.filter(s => !isOccupied(s)).length])));

// -- Camera

let size = { width: 0, height: 0 };
/** In the bottom left corner, on top of the plan. Only its button is left when it is closed. */
let legendSize = { width: 0, height: 0 };
let camera: Camera = { x: 0, y: 0, scale: 1, rotation: 0 };
let animation: { start: number; duration: number; at: (t: number) => Camera; target: Camera } | null = null;
let velocity: Point | null = null;
/** The angle to turn to while somebody already moves the plan, after stopping an animation halfway */
let turnTo: number | null = null;
/** Turned by the customer with two fingers, so it stays that way after zooming out */
let turned = false;

function toScreen(p: Point): Point {
    const r = rotate({ x: p.x - camera.x, y: p.y - camera.y }, camera.rotation);
    return { x: size.width / 2 + r.x * camera.scale, y: size.height / 2 + r.y * camera.scale };
}

function toWorld(p: Point): Point {
    const r = rotate({ x: (p.x - size.width / 2) / camera.scale, y: (p.y - size.height / 2) / camera.scale }, -camera.rotation);
    return { x: camera.x + r.x, y: camera.y + r.y };
}

/** A line, or a figure of which only the outline is drawn */
function isWall(element: SeatingMasterplanElement) {
    return element.type === SeatingMasterplanElementType.Line || (!isFilled(element) && (element.type === SeatingMasterplanElementType.Rectangle || element.type === SeatingMasterplanElementType.Ellipse));
}

/** Everything a customer needs: the zones and the landmarks, not the empty parts of the drawing around them */
const overviewBounds = computed(() => {
    // Walls and drawn landmarks, such as a stage, are completely visible
    const drawn = elements.value.filter(e => isWall(e) || (e.landmark && e.type !== SeatingMasterplanElementType.Image && e.type !== SeatingMasterplanElementType.Text));
    let points: Point[] = [...scene.value.seats, ...landmarks.value, ...drawn.flatMap(e => getCorners(getElementBox(e)))];
    if (!scene.value.seats.length) {
        points = [...props.masterplan.zones, ...elements.value, { x: 0, y: 0 }];
    }
    const padding = 40;
    const left = Math.min(...points.map(p => p.x)) - padding;
    const right = Math.max(...points.map(p => p.x)) + padding;
    const top = Math.min(...points.map(p => p.y)) - padding;
    const bottom = Math.max(...points.map(p => p.y)) + padding;
    return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
});

let overview: { key: string; bounds: unknown; camera: Camera } | null = null;

function getOverview(rotation = 0): Camera {
    if (rotation) {
        return createOverview(rotation);
    }
    const bounds = overviewBounds.value;
    const key = [size.width, size.height, legendSize.width, legendSize.height].join('/');
    if (overview?.key !== key || overview.bounds !== bounds) {
        overview = { key, bounds, camera: createOverview(0) };
    }
    return { ...overview.camera };
}

/** Behind the legend if there is room beside the plan, otherwise above it or next to it */
function createOverview(rotation: number): Camera {
    const whole = fitOverview(0, 0, rotation);
    const candidates = [fitOverview(0, legendSize.height + 10, rotation), fitOverview(legendSize.width + 10, 0, rotation)];
    return isBehindLegend(whole) ? candidates.reduce((a, b) => b.scale > a.scale ? b : a) : whole;
}

function fitOverview(before: number, below: number, rotation: number): Camera {
    const { x, y, width, height } = overviewBounds.value;
    const [cos, sin] = [Math.abs(Math.cos(rotation)), Math.abs(Math.sin(rotation))];
    const scale = Math.min((size.width - before) / (width * cos + height * sin), (size.height - below) / (width * sin + height * cos), 1.25);
    const shift = rotate({ x: -before / 2 / scale, y: below / 2 / scale }, -rotation);
    return { x: x + shift.x, y: y + shift.y, rotation, scale };
}

function isBehindLegend(overview: Camera) {
    if (!legendSize.height) {
        return false;
    }
    const points: Point[] = [...scene.value.seats, ...elements.value.flatMap(e => getCorners(getElementBox(e)))];
    return withCamera(overview, () => points.map(toScreen)).some(p => p.x < legendSize.width + 25 && p.y > size.height - legendSize.height - 25);
}

/** The rows of the zone are horizontal, with the front row at the top. Stays next to or above the legend. */
function getZoneCamera(name: string): Camera {
    if (size.width < 600) {
        // There is only room above it
        return fitZone(name, { before: 34, after: 34, below: 20 + legendSize.height });
    }
    const whole = { before: 78, after: 78, below: 20 };
    if (!legendSize.height) {
        return fitZone(name, whole);
    }
    const candidates = [
        fitZone(name, whole),
        fitZone(name, { ...whole, before: legendSize.width + 50 }),
        fitZone(name, { ...whole, below: legendSize.height + 35 }),
        // A wide zone fills all the room between the legend and the edge, beside or above the zoom buttons
        fitZone(name, { before: legendSize.width + 28, after: 34, below: 20 }),
        fitZone(name, { before: legendSize.width + 28, after: 34, below: 115 }),
    ].map(target => ({ target, hidden: countHiddenSeats(name, target) }));
    // The largest one of the places where the least seats are hidden
    return candidates.reduce((a, b) => b.hidden < a.hidden || (b.hidden === a.hidden && b.target.scale > a.target.scale * 1.01) ? b : a).target;
}

/** Behind the legend or the zoom buttons, or at the left or right of the view */
function countHiddenSeats(name: string, target: Camera) {
    const radius = seatSize.value * target.scale / 2;
    const margin = radius + 4;
    return withCamera(target, () => scene.value.zones.find(z => z.name === name)!.seats.map(toScreen)
        .filter(p => p.x < radius || p.x > size.width - radius || controlRects.some(r => p.x > r.left - margin && p.x < r.right + margin && p.y > r.top - margin && p.y < r.bottom + margin)).length);
}

/** Where everything is when the camera would be there */
function withCamera<T>(other: Camera, callback: () => T): T {
    const current = camera;
    camera = other;
    try {
        return callback();
    } finally {
        camera = current;
    }
}

function fitZone(name: string, { before, after, below }: { before: number; after: number; below: number }): Camera {
    const zone = scene.value.zones.find(z => z.name === name)!;
    const rotation = -zone.rotation;
    const points = zone.seats.map(s => rotate(s, rotation));
    const left = Math.min(...points.map(p => p.x)) - seatSize.value / 2;
    const right = Math.max(...points.map(p => p.x)) + seatSize.value / 2;
    const top = Math.min(...points.map(p => p.y)) - seatSize.value / 2;
    const bottom = Math.max(...points.map(p => p.y)) + seatSize.value / 2;

    // Room for the letters of the rows (and the zoom buttons), and for an arrow above the first row
    const above = 50;
    // Blocks that stand apart are easier to understand when all of them are visible
    const fitWidth = (size.width - before - after) / (right - left);
    const usualMinimum = zone.blocks.length > 1 ? 0.62 : (size.width < 600 ? 0.78 : 0.7);
    // When the rows almost fit, only their first and last seat would be behind the letters at the edge
    const minimum = fitWidth > 0.6 ? Math.min(fitWidth, usualMinimum) : usualMinimum;
    const selectable = 1.1 * selectableSeatSize / seatSize.value;
    const fit = Math.min(fitWidth, (size.height - above - below) / (bottom - top), 1.25);
    const scale = Math.max(fit, minimum, selectable);

    // A zone that does not fit starts at the front row
    const visible = (size.height - above - below) / scale;
    const middle = bottom - top > visible ? top + visible / 2 : (top + bottom) / 2;
    const center = rotate({ x: (left + right) / 2 - (before - after) / 2 / scale, y: middle - (above - below) / 2 / scale }, -rotation);
    return { ...center, scale, rotation };
}

function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function moveTo(target: Camera) {
    clearTimeout(ownSeatsTimeout);
    velocity = null;
    turnTo = null;
    const path = interpolateCamera(camera, target, size.width);
    settlesLater = false;
    animation = {
        start: performance.now(),
        duration: prefersReducedMotion() ? 0 : Math.min(1300, Math.max(350, path.length * 420)),
        at: path.at,
        target,
    };
    // The names look for the best place there, not the one closest to where they are now
    for (const placed of labels) {
        placed.candidate = 0;
    }
    requestDraw();
}

/** With `near`, that part of a zone that is larger than the view is visible */
function showZone(name: string | null, near?: Point) {
    activeZone.value = name;
    atOwnSeats.value = false;
    turned = false;
    const target = name === null ? getOverview() : getZoneCamera(name);
    if (near) {
        const p = withCamera(target, () => toScreen(near));
        const below = size.width < 600 ? legendSize.height : 0;
        const shift = rotate({
            x: p.x - Math.max(50, Math.min(size.width - 50, p.x)),
            y: p.y - Math.max(60, Math.min(size.height - below - 50, p.y)),
        }, -target.rotation);
        target.x += shift.x / target.scale;
        target.y += shift.y / target.scale;
    }
    moveTo(target);
}

function showPart(ownSeats: boolean) {
    if (ownSeats) {
        showOwnSeats();
    } else {
        showZone(null);
    }
}

/** Somebody takes over during an animation. Only the turn is finished, because a plan that stays askew is hard to read. */
function interrupt() {
    if (animation) {
        turnTo = closestAngle(animation.target.rotation, camera.rotation);
        animation = null;
    }
    clearTimeout(ownSeatsTimeout);
}

const showLegend = ref(true);

/** Where the camera goes for the chosen tab */
function getUsualCamera(): Camera {
    if (atOwnSeats.value && getOwnSeats().length) {
        return getOwnSeatsCamera();
    }
    return activeZone.value === null ? getOverview(turned ? camera.rotation : 0) : getZoneCamera(activeZone.value);
}

/** Who moved the plan is looking at something else */
function isAtUsualCamera() {
    const current = animation?.target ?? camera;
    const usual = getUsualCamera();
    return Math.hypot(current.x - usual.x, current.y - usual.y) * current.scale < 2 && Math.abs(current.scale / usual.scale - 1) < 0.01;
}

function toggleLegend(show: boolean) {
    const canMove = isAtUsualCamera();
    const hasFocus = legend.value?.contains(document.activeElement);

    showLegend.value = show;
    nextTick(() => {
        if (!view.value) {
            return;
        }
        measureControls();
        if (hasFocus) {
            legend.value?.querySelector<HTMLElement>(show ? '.close-legend' : '.open-legend')?.focus({ preventScroll: true });
        }
        if (canMove && !isAtUsualCamera()) {
            moveTo(getUsualCamera());
        }
        requestDraw();
    }).catch(console.error);
}

/** Only without choosing: whether the view is at the seats of the ticket */
const atOwnSeats = ref(false);
let ownSeatsTimeout: ReturnType<typeof setTimeout> | undefined;
/** Draws the attention to the own seats when the camera arrives there */
let pulseStart: number | null = null;

function getOwnSeats() {
    return scene.value.seats.filter(s => selectedKeys.value.has(s.key));
}

/** Close enough to read the numbers around the own seats, with the front row at the top */
function getOwnSeatsCamera(): Camera {
    const seats = getOwnSeats();
    const x = seats.reduce((sum, s) => sum + s.x, 0) / seats.length;
    const y = seats.reduce((sum, s) => sum + s.y, 0) / seats.length;
    const furthest = Math.max(...seats.map(s => Math.hypot(s.x - x, s.y - y))) + 3 * seatSize.value;
    const scale = Math.min(34 / seatSize.value, Math.min(size.width, size.height) / 2 / furthest);
    const zone = scene.value.zones.find(z => z.seats.includes(seats[0]))!;
    return { x, y, rotation: -zone.rotation, scale: Math.max(scale, getOverview().scale) };
}

function showOwnSeats() {
    if (!getOwnSeats().length) {
        return;
    }
    atOwnSeats.value = true;
    turned = false;
    pulseStart = null;
    moveTo(getOwnSeatsCamera());
}

/** The buttons can also end in another zone or in the overview */
let settlesLater = false;

function zoomBy(factor: number) {
    // Several clicks in a row are added up
    const from = animation?.target ?? camera;
    const target = Math.min(getMaxScale(), from.scale * factor);
    if (target <= getOverview().scale * 1.05) {
        showZone(null);
        return;
    }
    moveTo({ ...from, scale: target });
    settlesLater = true;
}

function zoomAt(factor: number, origin: Point) {
    const before = toWorld(origin);
    // The overview of a turned plan can be smaller
    const minimum = Math.min(getOverview().scale * 0.9, camera.scale);
    camera.scale = Math.min(getMaxScale(), Math.max(minimum, camera.scale * factor));
    const after = toWorld(origin);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
}

function turnAt(angle: number, origin: Point) {
    const before = toWorld(origin);
    camera.rotation += angle;
    const after = toWorld(origin);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
}

function pan(dx: number, dy: number) {
    const d = rotate({ x: dx / camera.scale, y: dy / camera.scale }, -camera.rotation);
    const { x, y, width, height } = overviewBounds.value;
    camera.x = Math.min(x + width / 2, Math.max(x - width / 2, camera.x - d.x));
    camera.y = Math.min(y + height / 2, Math.max(y - height / 2, camera.y - d.y));
}

/** Almost straight becomes straight, for the whole hall or for the rows of the zone */
function straighten() {
    const zone = scene.value.zones.find(z => z.name === activeZone.value);
    const angle = [0, ...(zone ? [-zone.rotation] : [])].map(a => closestAngle(a, camera.rotation)).find(a => Math.abs(a - camera.rotation) < 0.17);
    if (angle !== undefined) {
        turnTo = angle;
        turned = false;
    }
}

/** After a gesture: show the whole plan when almost everything is visible again, and mark the zone in the middle of the view */
function settle() {
    if (turned) {
        straighten();
    }
    const upright = getOverview();
    const overview = turned ? getOverview(camera.rotation) : upright;
    if (camera.scale <= Math.max(upright.scale, overview.scale) * 1.08) {
        if (turned) {
            activeZone.value = null;
            atOwnSeats.value = false;
            moveTo(overview);
        } else {
            showZone(null);
        }
        return;
    }
    if (readonly.value) {
        atOwnSeats.value = getOwnSeats().map(toScreen).some(p => p.x > 0 && p.y > 0 && p.x < size.width && p.y < size.height);
        requestDraw();
        return;
    }
    const middle = toWorld({ x: size.width / 2, y: size.height / 2 });
    let nearest: { name: string; distance: number } | null = null;
    for (const zone of scene.value.zones) {
        for (const seat of zone.seats) {
            const distance = Math.hypot(seat.x - middle.x, seat.y - middle.y);
            if (!nearest || distance < nearest.distance) {
                nearest = { name: zone.name, distance };
            }
        }
    }
    activeZone.value = nearest?.name ?? null;
    requestDraw();
}

// -- Gestures

const pointers = new Map<number, Point>();
let tapStart: { point: Point; moved: boolean; /** While the plan was still on its way to another part of the hall */ early: boolean } | null = null;
let lastMove = 0;
/** How far two fingers turned. Only a clear turn counts, because nobody zooms with two fingers without turning them a bit. */
let fingerTurn = 0;
let isTurning = false;
const dragging = ref(false);
let hoveredKey: string | null = null;
const hovered = shallowRef<(Point & { text: string; below: boolean }) | null>(null);
/** In the overview, where a click goes to that zone */
const hoveredZone = ref<string | null>(null);

function stopHover() {
    hoveredKey = null;
    hovered.value = null;
    hoveredZone.value = null;
    requestDraw();
}

/** A finger also leaves after a tap, when the explanation just appeared */
function onPointerLeave(event: PointerEvent) {
    if (event.pointerType === 'mouse') {
        stopHover();
    }
}

function isAlmostThere() {
    if (!animation) {
        return true;
    }
    const { target } = animation;
    return Math.abs(Math.log(camera.scale / target.scale)) < 0.06 && Math.hypot(camera.x - target.x, camera.y - target.y) * camera.scale < 25;
}

function getPoint(event: { clientX: number; clientY: number }): Point {
    const bounds = canvas.value!.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
    }
    canvas.value!.setPointerCapture(event.pointerId);
    clearTimeout(ownSeatsTimeout);
    const point = getPoint(event);
    // Stopping a movement is not a choice
    tapStart = pointers.size === 0 ? { point, moved: !!velocity, early: !isAlmostThere() } : null;
    pointers.set(event.pointerId, point);
    fingerTurn = 0;
    isTurning = false;
    velocity = null;
    hovered.value = null;
}

function onPointerMove(event: PointerEvent) {
    const point = getPoint(event);
    const previous = pointers.get(event.pointerId);
    if (!previous) {
        if (event.pointerType === 'mouse') {
            updateHover(point);
        }
        return;
    }

    if (tapStart && !tapStart.moved) {
        if (Math.hypot(point.x - tapStart.point.x, point.y - tapStart.point.y) < 7) {
            return;
        }
        tapStart.moved = true;
        dragging.value = true;
    }
    interrupt();

    const others = [...pointers].filter(([id]) => id !== event.pointerId).map(([, p]) => p);
    if (others.length) {
        const other = others[0];
        const from = Math.hypot(previous.x - other.x, previous.y - other.y);
        const to = Math.hypot(point.x - other.x, point.y - other.y);
        if (from > 0 && to > 0) {
            const middle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 };
            zoomAt(to / from, middle);
            const angle = closestAngle(Math.atan2(point.y - other.y, point.x - other.x) - Math.atan2(previous.y - other.y, previous.x - other.x), 0);
            fingerTurn += angle;
            if (isTurning) {
                turnAt(angle, middle);
            } else if (Math.abs(fingerTurn) > 0.2) {
                isTurning = true;
                turned = true;
                turnTo = null;
            }
        }
        pan((point.x - previous.x) / 2, (point.y - previous.y) / 2);
        velocity = null;
    } else {
        const dx = point.x - previous.x;
        const dy = point.y - previous.y;
        pan(dx, dy);
        const now = performance.now();
        const elapsed = Math.max(4, now - lastMove);
        lastMove = now;
        const old = velocity ?? { x: 0, y: 0 };
        velocity = { x: old.x * 0.6 + dx / elapsed * 0.4, y: old.y * 0.6 + dy / elapsed * 0.4 };
    }
    pointers.set(event.pointerId, point);
    requestDraw();
}

function onPointerUp(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) {
        return;
    }
    fingerTurn = 0;
    isTurning = false;
    if (pointers.size) {
        return;
    }
    dragging.value = false;
    if (tapStart && !tapStart.moved && event.type === 'pointerup') {
        velocity = null;
        // Nobody means a seat that happens to pass by
        if (!tapStart.early) {
            onTap(tapStart.point);
        }
        return;
    }
    if (velocity && performance.now() - lastMove < 60 && Math.hypot(velocity.x, velocity.y) > 0.15) {
        requestDraw();
        return;
    }
    velocity = null;
    settle();
}

let wheelTimeout: ReturnType<typeof setTimeout> | undefined;
let lastTrackpadPan = 0;

function onWheel(event: WheelEvent) {
    event.preventDefault();
    interrupt();
    velocity = null;
    hovered.value = null;
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 30;
    const wheelDelta = (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0;

    // The notches of a mouse wheel come in steps of 120. Two fingers on a trackpad move the plan, like they scroll elsewhere.
    const isMouse = lines !== 1 || (event.deltaX === 0 && wheelDelta !== 0 && wheelDelta % 120 === 0 && event.timeStamp - lastTrackpadPan > 300);
    if (event.ctrlKey || event.metaKey) {
        zoomAt(Math.exp(-Math.max(-40, Math.min(40, event.deltaY * lines)) / 100), getPoint(event));
    } else if (isMouse) {
        zoomAt(Math.exp(-Math.max(-150, Math.min(150, event.deltaY * lines)) / 400), getPoint(event));
    } else {
        lastTrackpadPan = event.timeStamp;
        pan(-event.deltaX, -event.deltaY);
    }
    requestDraw();
    clearTimeout(wheelTimeout);
    wheelTimeout = setTimeout(settle, 250);
}

// Safari sends a trackpad pinch as gesture events
let gestureScale = 1;
function onGestureStart(event: Event) {
    event.preventDefault();
    gestureScale = 1;
}
function onGestureChange(event: Event) {
    event.preventDefault();
    if (pointers.size) {
        return;
    }
    interrupt();
    velocity = null;
    const gesture = event as Event & { scale: number; clientX: number; clientY: number };
    zoomAt(gesture.scale / gestureScale, getPoint(gesture));
    gestureScale = gesture.scale;
    requestDraw();
    clearTimeout(wheelTimeout);
    wheelTimeout = setTimeout(settle, 250);
}

// -- Choosing seats

function findSeat(point: Point, tolerance: number): SceneSeat | null {
    const world = toWorld(point);
    let nearest: { seat: SceneSeat; distance: number } | null = null;
    for (const seat of scene.value.seats) {
        const distance = Math.hypot(seat.x - world.x, seat.y - world.y);
        if (distance * camera.scale <= tolerance && (!nearest || distance < nearest.distance)) {
            nearest = { seat, distance };
        }
    }
    return nearest?.seat ?? null;
}

function canSelect() {
    return seatSize.value * camera.scale >= selectableSeatSize;
}

/** While the seats are too small to choose */
function findZone(point: Point, tolerance: number): string | null {
    const tag = zoneTags.find(t => point.x >= t.left && point.x <= t.right && point.y >= t.top && point.y <= t.bottom);
    const seat = tag ? null : findSeat(point, tolerance);
    return tag?.name ?? scene.value.zones.find(z => seat && z.seats.includes(seat))?.name ?? null;
}

/** Behind the legend or the buttons, where a seat is not visible */
function isCovered(point: Point) {
    return controlRects.some(r => point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom);
}

/** The last tap that went to a zone: the second tap of a double tap is not a choice */
let zoomTap: { point: Point; time: number } | null = null;

function onTap(point: Point) {
    if (readonly.value || isCovered(point)) {
        return;
    }
    if (zoomTap && performance.now() - zoomTap.time < 600 && Math.hypot(point.x - zoomTap.point.x, point.y - zoomTap.point.y) < 25) {
        return;
    }
    if (!canSelect()) {
        const name = findZone(point, 45);
        if (name !== null) {
            zoomTap = { point, time: performance.now() };
            hoveredZone.value = null;
            showZone(name, findSeat(point, 45) ?? undefined);
        }
        return;
    }
    const seat = findSeat(point, Math.max(20, seatSize.value * camera.scale * 0.65));
    if (!seat) {
        return;
    }
    const zone = scene.value.zones.find(z => z.seats.includes(seat));
    if (activeZone.value !== null && zone && zone.name !== activeZone.value && (focus.get(zone.name) ?? 1) < 0.9) {
        // Go to a dimmed zone first, so nobody chooses a seat there by accident
        showZone(zone.name, seat);
        return;
    }
    if (props.onClickSeat) {
        props.onClickSeat(toReservedSeat(seat));
        return;
    }
    toggleSeat(seat);
}

function toReservedSeat(seat: SceneSeat) {
    return ReservedSeat.create({ section: seat.section.id, row: seat.row.label, seat: seat.seat.label });
}

function toggleSeat(seat: SceneSeat) {
    if (selectedKeys.value.has(seat.key)) {
        props.setSeats?.(props.seats.filter(s => seatKey(s.section, s.row, s.seat) !== seat.key));
        return;
    }
    if (isOccupied(seat)) {
        // Next to the seat: a toast would cover the button to confirm on a phone
        showTooltip(seat, $t('%12r'));
        clearTimeout(tooltipTimeout);
        tooltipTimeout = setTimeout(() => hovered.value = null, 2000);
        return;
    }

    const seats = [...props.seats, toReservedSeat(seat)];
    if (props.amount && seats.length > props.amount) {
        // Replaces the seat that is the furthest away
        const positions = new Map(scene.value.seats.map(s => [s.key, s]));
        let furthest = { index: 0, distance: -1 };
        for (const [index, selected] of props.seats.entries()) {
            const position = positions.get(seatKey(selected.section, selected.row, selected.seat));
            const distance = position ? Math.hypot(position.x - seat.x, position.y - seat.y) : Infinity;
            if (distance > furthest.distance) {
                furthest = { index, distance };
            }
        }
        seats.splice(furthest.index, 1);
    }
    props.setSeats?.(seats);
}

let tooltipTimeout: ReturnType<typeof setTimeout> | undefined;

function showTooltip(seat: SceneSeat, text: string) {
    const { x, y } = toScreen(seat);
    const distance = seatSize.value * camera.scale / 2 + 6;
    const below = y - distance < 32;
    hovered.value = { x, y: below ? y + distance : y - distance, text, below };
}

function updateHover(point: Point) {
    const covered = isCovered(point);
    const zone = covered || canSelect() || readonly.value ? null : findZone(point, 20);
    if (zone !== hoveredZone.value) {
        hoveredZone.value = zone;
        requestDraw();
    }
    const seat = canSelect() && !covered ? findSeat(point, seatSize.value * camera.scale * 0.65) : null;
    if (seat && seat.key !== hoveredKey) {
        props.onHoverSeat?.(toReservedSeat(seat));
    }
    hoveredKey = seat?.key ?? null;
    if (!seat || (isOccupied(seat) && !props.onClickSeat)) {
        hovered.value = null;
        return;
    }
    const category = props.seatingPlan.categories.length > 1 ? props.seatingPlan.categories.find(c => c.id === seat.seat.category)?.name.toString() : undefined;
    clearTimeout(tooltipTimeout);
    // The tab already shows the name of the zone
    showTooltip(seat, [seat.section.name.toString() === activeZone.value ? undefined : seat.section.name.toString(), getSeatLabel(seat.row.label, seat.seat.label), seat.seat.accessibility ? getSeatMarkingName(seat.seat.accessibility) : undefined, category].filter(Boolean).join(' • '));
}

// -- Drawing

const colorNames = ['text', 'gray-text', 'border', 'button-border', 'background', 'shade', 'shade-darker', 'primary'] as const;
let colors = {} as Record<typeof colorNames[number], string>;
/** The colors of the categories like the legend shows them: darker or lighter if they are hard to see on the background */
let visibleColors = new Map<string, string>();
/** For what stands on the main color */
let primaryContrast = '#ffffff';

const dark = useDarkMode();
const figurePaths = computed(() => new Map(elements.value.map(e => [e.id, new Path2D(getFigurePath(e))])));
const images = new Map<string, { image: HTMLImageElement | HTMLCanvasElement; bitmap: HTMLCanvasElement }>();
let labels: PlacedLabel[] = [];
let zoneTags: (Rect & { name: string })[] = [];
/** How clearly every zone is drawn: the other zones are dimmed while you choose in one */
const focus = new Map<string, number>();
let tagOpacity = 1;
/** How far the color of a seat already changed after choosing it, from 0 to 1. Null before the first drawing. */
let chosen: Map<string, number> | null = null;
let pictureOpacity = 1;
/** 0 for dots in the overview, 1 for seats with a number */
let detail = 0;
/** How clearly the texts and icons are drawn that you only see after zooming in, from 0 to 1 */
let closeUp = 0;
let frame = 0;
let lastDraw = 0;

function requestDraw() {
    if (!frame) {
        frame = requestAnimationFrame(onFrame);
    }
}

function onFrame(now: number) {
    frame = 0;
    const elapsed = Math.min(50, now - lastDraw);
    lastDraw = now;
    let moving = pointers.size > 0;

    if (animation) {
        const progress = animation.duration ? Math.min(1, Math.max(0, now - animation.start) / animation.duration) : 1;
        camera = animation.at(ease(progress));
        moving = true;
        if (progress >= 1) {
            animation = null;
            // Not again after zooming in further
            pulseStart = atOwnSeats.value && !settlesLater && !prefersReducedMotion() ? now : null;
            if (settlesLater) {
                settle();
            }
        }
    } else if (velocity && !pointers.size) {
        pan(velocity.x * elapsed, velocity.y * elapsed);
        const friction = Math.exp(-elapsed / 220);
        velocity = { x: velocity.x * friction, y: velocity.y * friction };
        moving = true;
        if (Math.hypot(velocity.x, velocity.y) < 0.02) {
            velocity = null;
            settle();
        }
    }

    if (turnTo !== null) {
        const next = follow({ x: camera.rotation * 100, y: 0 }, { x: turnTo * 100, y: 0 }, 1 - Math.exp(-elapsed / 90));
        camera.rotation = next.x / 100;
        moving = true;
        if (camera.rotation === turnTo) {
            turnTo = null;
        }
    }

    const fading = draw(!moving, elapsed);
    if (animation || velocity || moving || fading) {
        if (!pointers.size || animation || fading || turnTo !== null) {
            requestDraw();
        }
    }
}

/** Returns whether the color of a seat is still changing */
function updateChosen(elapsed: number): boolean {
    if (!chosen || prefersReducedMotion()) {
        chosen = new Map([...selectedKeys.value].map(key => [key, 1]));
        return false;
    }
    let changing = false;
    for (const key of new Set([...selectedKeys.value, ...chosen.keys()])) {
        const target = selectedKeys.value.has(key) ? 1 : 0;
        const current = chosen.get(key) ?? 0;
        const next = target > current ? Math.min(target, current + elapsed / 180) : Math.max(target, current - elapsed / 120);
        if (next) {
            chosen.set(key, next);
        } else {
            chosen.delete(key);
        }
        changing ||= next !== target;
    }
    return changing;
}

function clamp01(value: number) {
    return Math.max(0, Math.min(1, value));
}

/** Of the camera that shows the whole plan. Calculated once for every frame. */
let overviewScale = 1;

/** On a large screen, the overview of a small hall can already show the numbers of the seats. That is not zooming in. */
function isCloseUp() {
    return camera.scale > overviewScale * 1.1 && seatSize.value * camera.scale >= selectableSeatSize;
}

/** Returns whether something is still fading in or out */
function draw(still: boolean, elapsed: number): boolean {
    const context = canvas.value?.getContext('2d');
    if (!context || !size.width) {
        return false;
    }
    const ratio = canvas.value!.width / size.width;
    const { scale, rotation } = camera;
    overviewScale = getOverview().scale;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    const figuresContext = figuresCanvas.value?.getContext('2d') ?? context;
    if (figuresContext !== context) {
        figuresContext.setTransform(ratio, 0, 0, ratio, 0, 0);
        figuresContext.clearRect(0, 0, size.width, size.height);
    }

    // Far away a seat is a dot in the color of its category, close by it looks like the seats of other seating plans
    const seat = seatSize.value * scale;
    const wantedDetail = clamp01((seat - selectableSeatSize + 3) / 3);
    // Halfway is only for while it moves: numbers that you can not read or choose yet disappear
    const targetDetail = still ? Math.floor(wantedDetail) : wantedDetail;
    detail = still ? (Math.abs(targetDetail - detail) < 0.02 ? targetDetail : detail + (targetDetail - detail) * (1 - Math.exp(-elapsed / 80))) : targetDetail;
    const margin = seat;
    context.textAlign = 'center';
    context.textBaseline = 'middle';

    let fading = updateChosen(elapsed) || detail !== targetDetail;
    // The seats and texts on a picture distract from the zone that is chosen, just like the other zones
    const pictureTarget = activeZone.value === null ? 1 : 0.35;
    pictureOpacity = Math.abs(pictureTarget - pictureOpacity) < 0.01 ? pictureTarget : pictureOpacity + (pictureTarget - pictureOpacity) * (1 - Math.exp(-elapsed / 110));
    fading ||= pictureOpacity !== pictureTarget;
    const closeUpTarget = isCloseUp() ? 1 : 0;
    closeUp = Math.abs(closeUpTarget - closeUp) < 0.01 ? closeUpTarget : closeUp + (closeUpTarget - closeUp) * (1 - Math.exp(-elapsed / 80));
    fading ||= closeUp !== closeUpTarget;
    const { background, figures, signs, overlay } = layers.value;
    rowLabelRects = [];
    drawElements(figuresContext, ratio, still, background);
    for (const zone of scene.value.zones) {
        const target = activeZone.value === null || activeZone.value === zone.name ? 1 : 0.28;
        const current = focus.get(zone.name) ?? 1;
        const zoneOpacity = Math.abs(target - current) < 0.01 ? target : current + (target - current) * (1 - Math.exp(-elapsed / 110));
        focus.set(zone.name, zoneOpacity);
        fading ||= zoneOpacity !== target;
    }
    drawElements(figuresContext, ratio, still, figures);
    drawLights();
    drawElements(context, ratio, still, signs);

    for (const zone of scene.value.zones) {
        const zoneOpacity = focus.get(zone.name)!;
        drawTables(context, zone, { ratio, opacity: zoneOpacity, nameOpacity: zoneOpacity * detail * (1 - tagOpacity) });
        for (const block of zone.blocks) {
            const angle = rotation + block.rotation;
            const cos = Math.cos(angle) * ratio;
            const sin = Math.sin(angle) * ratio;
            for (const s of block.seats) {
                const p = toScreen(s);
                if (p.x < -margin || p.y < -margin || p.x > size.width + margin || p.y > size.height + margin) {
                    continue;
                }
                const turned = s.angle ? { cos: Math.cos(angle + s.angle) * ratio, sin: Math.sin(angle + s.angle) * ratio } : { cos, sin };
                drawSeat(context, s, p, { ...turned, ratio, detail, opacity: zoneOpacity });
            }

            // Without the letters of the other zones, which would stand between the seats
            const isOther = atOwnSeats.value && !zone.seats.some(s => selectedKeys.value.has(s.key));
            const labelOpacity = isOther ? 0 : detail * (activeZone.value === null ? 1 : clamp01((zoneOpacity - 0.5) * 2));
            if (labelOpacity > 0) {
                context.setTransform(ratio, 0, 0, ratio, 0, 0);
                context.globalAlpha = labelOpacity;
                context.font = `500 ${Math.min(13, 12 * Math.max(1, scale))}px ${font}`;
                for (const row of block.rows) {
                    drawRowLabels(context, row, Math.abs(sin) < 0.05 * ratio && cos > 0);
                }
                context.globalAlpha = 1;
            }
        }
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawElements(context, ratio, still, overlay);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    fading = drawPulse(context) || fading;
    // Only in the overview, not while the plan moves from one zone to another
    const isOverview = activeZone.value === null && !atOwnSeats.value && !canSelect();
    // After zooming out they appear in their final place, when the plan almost stands still
    const isArriving = !!animation && !tagOpacity && Math.abs(Math.log(scale / animation.target.scale)) > 0.25;
    const tagTarget = isOverview && !isArriving ? 1 : 0;
    tagOpacity = tagTarget > tagOpacity ? Math.min(tagTarget, tagOpacity + elapsed / 250) : Math.max(tagTarget, tagOpacity - elapsed / 250);
    fading ||= tagOpacity !== tagTarget;
    fading = drawZoneTags(context, { opacity: tagOpacity, elapsed, still }) || fading;
    drawSelection(context, 1 - detail);
    updateArrows(detail);
    fading = drawDirections(context, elapsed, still) || fading;
    return drawLabels(context, elapsed) || fading;
}

const tables = computed(() => new Map(scene.value.zones.map(zone => [zone, zone.blocks.flatMap(b => b.tables).map(corners => ({
    path: new Path2D(toPath(corners, corners.length > 4 ? 2 : 6)),
    corners,
    middle: { x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length },
}))])));

/** With the name of the zone on it, once the names next to the zones are gone */
function drawTables(context: CanvasRenderingContext2D, zone: SceneZone, { ratio, opacity, nameOpacity }: { ratio: number; opacity: number; nameOpacity: number }) {
    for (const { path, corners, middle } of tables.value.get(zone)!) {
        const origin = toScreen({ x: 0, y: 0 });
        const cos = Math.cos(camera.rotation) * camera.scale * ratio;
        const sin = Math.sin(camera.rotation) * camera.scale * ratio;
        context.setTransform(cos, sin, -sin, cos, origin.x * ratio, origin.y * ratio);
        context.globalAlpha = opacity;
        context.fillStyle = getThemeColor(tableColor, dark.value);
        context.fill(path);

        if (nameOpacity > 0 && scene.value.zones.length > 1) {
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            const { left, right, top, bottom } = getBoundingRect(corners.map(toScreen));
            context.font = `600 13px ${font}`;
            // A bit smaller when that is enough to fit on the table
            const fontSize = Math.min(13, 13 * (right - left - 6) / context.measureText(zone.name).width);
            if (bottom - top > 18 && fontSize >= 10) {
                context.font = `600 ${fontSize}px ${font}`;
                const p = toScreen(middle);
                context.globalAlpha = nameOpacity;
                context.fillStyle = colors.text;
                context.fillText(zone.name, p.x, p.y + 1);
            }
        }
        context.globalAlpha = 1;
    }
}

/** A row that is wider than the view keeps its letter at the edge, unless the plan is turned */
function drawRowLabels(context: CanvasRenderingContext2D, row: SceneRow, horizontal: boolean) {
    if (!row.label) {
        return;
    }
    const points = row.points.map(toScreen);
    // The letters do not become smaller with the seats, so they keep the same distance on the screen
    const distance = Math.max(13, 16 * camera.scale);
    const [left, right] = row.ends.map((end) => {
        const p = toScreen(end);
        const direction = rotate(end.direction, camera.rotation);
        return { x: p.x + direction.x * distance, y: p.y + direction.y * distance };
    });
    if (points.every(p => p.y < -10 || p.y > size.height + 10) || (horizontal && (right.x < 0 || left.x > size.width))) {
        return;
    }
    const edge = 14;
    // Only on the left and when both ends are outside of the view, because the letter covers the seats at the edge
    const isStuck = horizontal && points.length > 1 && left.x < edge && right.x > size.width - edge;
    for (const [p, stuck, hasRoom] of [[left, isStuck, row.ends[0].hasRoom], [right, false, row.ends[1].hasRoom]] as const) {
        if (!hasRoom && !stuck) {
            continue;
        }
        let y = p.y;
        if (stuck) {
            // A curved row is not at the same height everywhere
            const next = Math.max(1, points.findIndex(p => p.x >= edge));
            const from = points[next - 1];
            const to = points[next];
            const slope = (to.y - from.y) / Math.max(1, to.x - from.x);
            y = from.y + slope * (edge - from.x);
            // Covers the seats behind it, which are turned in a curved row
            const height = Math.max(26, seatSize.value * camera.scale + Math.abs(slope) * 40 + 4);
            context.fillStyle = colors.shade;
            context.beginPath();
            addRoundedRect(context, 0, y - height / 2, 26, height, [0, 7, 7, 0]);
            context.fill();
        }
        if (!stuck) {
            // Readable on a wall or stairs
            context.lineJoin = 'round';
            context.lineWidth = 5;
            context.strokeStyle = colors.background;
            context.strokeText(row.label, p.x, y + 1);
        }
        context.fillStyle = colors['gray-text'];
        const middle = stuck ? edge : p.x;
        context.fillText(row.label, middle, y + 1);
        rowLabelRects.push({ left: middle - 8, right: middle + 8, top: y - 9, bottom: y + 9 });
    }
}

/** From here everything is drawn around the middle of the element, at the scale of the plan */
function moveToElement(context: CanvasRenderingContext2D, ratio: number, element: SeatingMasterplanElement) {
    const p = toScreen(element);
    const angle = camera.rotation + element.rotation / 180 * Math.PI;
    const cos = Math.cos(angle) * camera.scale * ratio;
    const sin = Math.sin(angle) * camera.scale * ratio;
    context.setTransform(cos, sin, -sin, cos, p.x * ratio, p.y * ratio);
    context.transform(...getFigureMatrix(element), 0, 0);
}

function drawElements(context: CanvasRenderingContext2D, ratio: number, still: boolean, elements: SeatingMasterplanElement[]) {
    for (const element of elements) {
        if ((element.type === SeatingMasterplanElementType.Text && !element.fixed) || directions.get(element.id)?.opacity) {
            continue;
        }
        const { width, height } = element;
        moveToElement(context, ratio, element);

        if (element.type === SeatingMasterplanElementType.Image) {
            const loaded = images.get(element.id);
            if (loaded) {
                // Drawing a vector image takes too long to repeat for every frame of a movement
                context.globalAlpha = pictureOpacity;
                context.drawImage(still ? loaded.image : loaded.bitmap, -width / 2, -height / 2, width, height);
                context.globalAlpha = 1;
            }
            continue;
        }
        const color = getElementColor(element, dark.value);
        const path = figurePaths.value.get(element.id)!;
        if (isSign(element)) {
            context.rotate(toRadians(getUprightAngle(element, toDegrees(camera.rotation))));
            const signScale = getSignScale(element, camera.scale, overviewScale);
            context.scale(signScale, signScale);
            context.globalAlpha = element.labelVisibility === SeatingMasterplanLabelVisibility.ZoomedIn ? closeUp : 1;
            if (isFilled(element)) {
                context.fillStyle = color;
                context.fill(path);
            }
            context.fillStyle = getSignColor(element, color);
            if (element.type === SeatingMasterplanElementType.Text) {
                const fontSize = getFontSize(element);
                context.font = `600 ${fontSize}px ${font}`;
                context.fillText(element.label.toString(), 0, fontSize * 0.07);
            } else {
                drawIcon(context, element, height * getIconShare(element));
            }
            context.globalAlpha = 1;
        } else if (isFilled(element)) {
            context.fillStyle = color;
            context.fill(path);
        } else {
            context.strokeStyle = color;
            context.lineWidth = getLineWidth(element, camera.scale);
            context.lineJoin = 'round';
            context.lineCap = 'round';
            context.stroke(path);
        }
    }
}

const beamPaths = computed(() => new Map(layers.value.lights.map(e => [e.id, new Path2D(getBeamPath(e))])));
/** Whether a part of the show lights is in the view, otherwise they do not have to move */
const lightsInView = ref(false);
let lightSeconds = 0;

function drawLights() {
    const context = lightsCanvas.value?.getContext('2d');
    if (!context || !size.width) {
        return;
    }
    const ratio = lightsCanvas.value!.width / size.width;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    // Two beams on the same place give more light. Less light around a chosen zone, like the picture.
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = pictureOpacity;

    const inView = layers.value.lights.filter(e => overlaps(getScreenRect(e), { left: 0, top: 0, right: size.width, bottom: size.height }));
    lightsInView.value = inView.length > 0;
    for (const element of inView) {
        moveToElement(context, ratio, element);
        context.translate(0, -element.height / 2);
        const gradient = context.createLinearGradient(0, 0, 0, element.height);
        for (const { offset, color } of getBeamColors(element.color, dark.value)) {
            gradient.addColorStop(offset, color);
        }
        context.fillStyle = gradient;
        const path = beamPaths.value.get(element.id)!;
        for (const { x, slope } of getBeams(element, lightSeconds)) {
            context.save();
            context.transform(1, 0, slope, 1, x, 0);
            context.fill(path);
            context.restore();
        }
    }
}

useShowLights(() => canvas.value, () => hasLights.value && lightsInView.value && !readonly.value, (seconds) => {
    lightSeconds = seconds;
    // Otherwise the whole plan is drawn in this frame
    if (!frame) {
        drawLights();
    }
});

/** In the middle of the current position */
function drawIcon(context: CanvasRenderingContext2D, element: SeatingMasterplanElement, iconSize: number) {
    const color = getSignColor(element, getElementColor(element, dark.value));
    const key = color + element.svg;
    const image = iconImages.get(key);
    if (image) {
        context.drawImage(image, -iconSize / 2, -iconSize / 2, iconSize, iconSize);
    } else if (image === undefined) {
        iconImages.set(key, null);
        const url = getSvgIconUrl(element.svg, color);
        if (url) {
            const loading = new Image();
            loading.onload = () => {
                iconImages.set(key, loading);
                requestDraw();
            };
            loading.src = url;
        }
    }
}

/** In a square of 24 by 24 */
function fillSeatIcon(context: CanvasRenderingContext2D, marking: SeatMarkings) {
    const { path, fillRule } = seatMarkingDrawings[marking];
    const drawing = seatIconPaths.get(marking) ?? new Path2D(path);
    seatIconPaths.set(marking, drawing);
    context.fill(drawing, fillRule);
}

function drawSeat(context: CanvasRenderingContext2D, s: SceneSeat, p: Point, { cos, sin, ratio, detail, opacity }: { cos: number; sin: number; ratio: number; detail: number; opacity: number }) {
    const selected = selectedKeys.value.has(s.key);
    const occupied = !selected && isOccupied(s);
    // Grows for a moment while it gets its color
    const part = chosen?.get(s.key) ?? 0;
    const drawnScale = camera.scale * (selected ? 1 + 0.12 * Math.sin(Math.PI * part) : 1);
    const width = s.width * drawnScale;
    const height = s.height * drawnScale;
    // On a ticket only the own seats have a color
    const ownColor = readonly.value ? '' : s.color;
    const visibleColor = visibleColors.get(ownColor) ?? ownColor;
    const color = (selected ? ownColor : visibleColor) || (selected ? colors.primary : (readonly.value ? colors.border : colors['gray-text']));
    const { accessibility } = s.seat;

    context.setTransform(cos, sin, -sin, cos, p.x * ratio, p.y * ratio);
    context.globalAlpha = opacity;
    context.beginPath();
    addRoundedRect(context, -width / 2, -height / 2, width, height, getSeatCorners(width, height));

    if (occupied) {
        context.fillStyle = colors.border;
        context.fill();
        if (highlightedKeys.value.has(s.key)) {
            context.strokeStyle = colors.primary;
            context.lineWidth = 2;
            context.stroke();
        }
    } else if (part < 1) {
        if (detail < 1) {
            context.fillStyle = color;
            context.fill();
        }
        if (detail > 0) {
            context.globalAlpha = detail * opacity;
            context.fillStyle = colors.background;
            context.fill();
            const isOwn = readonly.value && highlightedKeys.value.has(s.key);
            context.strokeStyle = isOwn ? colors.primary : colors.border;
            context.lineWidth = isOwn ? 2 : 1;
            context.stroke();
        }
    }
    if (part > 0) {
        context.globalAlpha = part * opacity;
        context.fillStyle = color;
        context.fill();
    }

    if (detail > 0) {
        // Numbers stay upright, also when their zone is turned
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.globalAlpha = detail * opacity * (occupied ? 0.25 : 1);
        context.fillStyle = part > 0.5 ? (ownColor ? Colors.getContrastColor(ownColor) : primaryContrast) : (occupied ? colors.text : (visibleColor || colors['gray-text']));
        context.font = `${selected ? 700 : 600} ${Math.min(14, 12 * Math.max(0.75, camera.scale)) * getNumberScale(s.seat.label)}px ${font}`;
        // The number is visible once you choose the seat
        if (!accessibility || selected) {
            context.fillText(s.seat.label, p.x, p.y + 1);
        }
    }
    if (accessibility && height > 8 && !(selected && detail > 0)) {
        // Instead of the number, which is too small together with an icon. Far away it stands on the color of the seat.
        const iconSize = Math.min(width, height) * 0.86;
        const iconScale = iconSize / 24 * ratio;
        const contrast = selected && !ownColor ? primaryContrast : Colors.getContrastColor(ownColor || (dark.value ? '#ffffff' : '#000000'));
        context.setTransform(iconScale, 0, 0, iconScale, (p.x - iconSize / 2) * ratio, (p.y - iconSize / 2) * ratio);
        context.globalAlpha = opacity * (occupied ? 0.25 : 1);
        context.fillStyle = selected || (!occupied && detail < 0.5) ? contrast : (occupied ? colors.text : (visibleColor || colors.text));
        fillSeatIcon(context, accessibility);
    }
    context.globalAlpha = 1;
}

/** In the overview a chosen seat is too small to find, so it gets a check mark */
function drawSelection(context: CanvasRenderingContext2D, opacity: number) {
    if (opacity <= 0) {
        return;
    }
    context.globalAlpha = opacity;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    for (const seat of scene.value.seats) {
        if (!selectedKeys.value.has(seat.key)) {
            continue;
        }
        const { x, y } = toScreen(seat);
        context.save();
        context.translate(x, y);
        const drawnScale = 1 - (1 - (chosen?.get(seat.key) ?? 1)) ** 3;
        context.scale(drawnScale, drawnScale);
        context.beginPath();
        context.arc(0, 0, 9, 0, 2 * Math.PI);
        context.fillStyle = colors.primary;
        context.fill();
        context.strokeStyle = colors.background;
        context.lineWidth = 2;
        context.stroke();
        context.beginPath();
        context.moveTo(-3.5, 0.3);
        context.lineTo(-1, 2.8);
        context.lineTo(3.7, -2.4);
        context.strokeStyle = primaryContrast;
        context.stroke();
        context.restore();
    }
    context.globalAlpha = 1;
}

/** Two rings around the own seats, that become larger and disappear. Returns whether they are still moving. */
function drawPulse(context: CanvasRenderingContext2D): boolean {
    const duration = 900;
    const elapsed = pulseStart === null ? Infinity : lastDraw - pulseStart;
    if (elapsed > 2 * duration) {
        return false;
    }
    const progress = elapsed % duration / duration;
    const radius = seatSize.value * camera.scale * (0.6 + 1.1 * (1 - (1 - progress) ** 2));
    context.globalAlpha = 0.55 * (1 - progress);
    context.strokeStyle = colors.primary;
    context.lineWidth = 3;
    for (const seat of getOwnSeats()) {
        const { x, y } = toScreen(seat);
        context.beginPath();
        context.arc(x, y, radius, 0, 2 * Math.PI);
        context.stroke();
    }
    context.globalAlpha = 1;
    return true;
}

type PlacedZoneName = { name: string; /** The part of the name that fits */ text: string; width: number; height: number; /** From the middle of the zone */ offset: Point };
let zoneNames: { key: string; scene: unknown; names: PlacedZoneName[] } | null = null;
/** Where the names are now, by zone, because they slide to another place */
const nameOffsets = new Map<string, Point>();

/** The place of the names only changes with the zoom. While the camera moves by itself, it is the place at the end. */
function getZoneNames(context: CanvasRenderingContext2D, still: boolean): PlacedZoneName[] {
    return withCamera(animation?.target ?? camera, () => {
        // Not on every frame of a gesture, because it takes a few milliseconds in a large hall
        const key = [Math.round(Math.log(camera.scale) * (still || animation ? 25 : 8)), size.width, size.height, legendSize.width, legendSize.height].join('/');
        const isLeaving = !!animation && (activeZone.value !== null || atOwnSeats.value);
        if (zoneNames?.scene !== scene.value || (zoneNames.key !== key && !isLeaving)) {
            zoneNames = { key, scene: scene.value, names: placeNames(context) };
        }
        return zoneNames.names;
    });
}

function shorten(text: string, width: number, measure: (text: string) => number): string {
    if (measure(text) <= width) {
        return text;
    }
    let length = text.length - 1;
    while (length > 1 && measure(text.slice(0, length).trimEnd() + '…') > width) {
        length--;
    }
    return text.slice(0, length).trimEnd() + '…';
}

function placeNames(context: CanvasRenderingContext2D): PlacedZoneName[] {
    const measure = (text: string, textFont: string) => {
        context.font = textFont;
        return context.measureText(text).width;
    };
    const { zones } = scene.value;
    const padding = readonly.value ? 16 : 36;
    const names = zones.map((zone) => {
        const text = shorten(zone.name, Math.min(240, size.width - 12 - padding), t => measure(t, `600 13px ${font}`));
        return { name: zone.name, text, width: measure(text, `600 13px ${font}`) + padding, height: 28, seats: zone.seats.map(toScreen), hasTable: zone.blocks.length === 1 && zone.blocks[0].tables.length > 0 };
    });
    // Not on the stage, which has its own name, on other texts or behind the legend and the zoom buttons
    const taken = [
        ...elements.value.filter(e => isSign(e) || (e.label.length > 0 && e.type !== SeatingMasterplanElementType.Image)).map((e) => {
            if (!isWall(e)) {
                return getScreenRect(e);
            }
            // There is room inside an outline, except on its own name
            const { x, y } = toScreen(e);
            const half = measure(e.label.toString(), `600 13px ${font}`) / 2 + 6;
            return { left: x - half, right: x + half, top: y - 10, bottom: y + 10 };
        }),
        ...controlRects.map(({ left, right, top, bottom }) => ({ left: left - 4, right: right + 4, top: top - 4, bottom: bottom + 4 })),
    ];
    // The names look calmer when they do not cross a wall
    const walls = elements.value.filter(e => isWall(e) && !isFilled(e)).map((e) => {
        const isLine = e.type === SeatingMasterplanElementType.Line;
        const corners = isLine ? getLinePoints(e) : getCorners(getElementBox(e));
        return (e.closed || !isLine ? [...corners, corners[0]] : corners).map(toScreen);
    });
    const places = placeZoneNames(names, seatSize.value * camera.scale / 2, taken, walls, { left: 6, top: 6, right: size.width - 6, bottom: size.height - 6 });
    return names.map(({ name, text, width, height }, index) => {
        const middle = toScreen(zones[index].center);
        return { name, text, width, height, offset: { x: places[index].x - middle.x, y: places[index].y - middle.y } };
    });
}

/** Closer to where something has to be. At the end exactly there, so everything stands still in the same place every time. */
function follow(current: Point, wanted: Point, part: number): Point {
    const next = { x: current.x + (wanted.x - current.x) * part, y: current.y + (wanted.y - current.y) * part };
    return Math.hypot(wanted.x - next.x, wanted.y - next.y) < 0.3 ? { ...wanted } : next;
}

function getScreenRect(element: SeatingMasterplanElement): Rect {
    const box = getElementBox(element);
    const signScale = isSign(element) ? getSignScale(element, camera.scale, overviewScale) : 1;
    return getBoundingRect(getCorners({ ...box, width: box.width * signScale, height: box.height * signScale }).map(toScreen));
}

/** Like the outline button, with an arrow: a click zooms in on the zone. Returns whether a name still moves. */
function drawZoneTags(context: CanvasRenderingContext2D, { opacity, elapsed, still }: { opacity: number; elapsed: number; still: boolean }): boolean {
    zoneTags = [];
    if (opacity <= 0 || scene.value.zones.length < 2) {
        nameOffsets.clear();
        return false;
    }
    let moving = false;
    const texts = getZoneNames(context, still).map(({ name, text, offset: wanted, width, height }) => {
        const offset = follow(nameOffsets.get(name) ?? wanted, wanted, 1 - Math.exp(-elapsed / 90));
        nameOffsets.set(name, offset);
        moving ||= offset.x !== wanted.x || offset.y !== wanted.y;
        const zone = scene.value.zones.find(z => z.name === name)!;
        const p = toScreen(zone.center);
        // Their place is remembered while the plan moves a little, but the whole name stays in the view
        const clamp = (value: number, length: number, viewLength: number) => camera.scale > overviewScale * 1.1 ? value : Math.max(6 + length / 2, Math.min(viewLength - 6 - length / 2, value));
        return { name, text, x: clamp(p.x + offset.x, width, size.width), y: clamp(p.y + offset.y, height, size.height), width, height };
    });

    context.globalAlpha = opacity;
    for (const { name, text, x, y, width, height } of texts) {
        const left = x - width / 2;
        const top = y - height / 2;

        context.font = `600 13px ${font}`;
        if (readonly.value) {
            // Only a name
            context.lineJoin = 'round';
            context.lineWidth = 5;
            context.strokeStyle = colors.background;
            context.strokeText(text, x, y + 1);
            context.fillStyle = colors['gray-text'];
            context.fillText(text, x, y + 1);
            continue;
        }

        context.save();
        context.shadowColor = 'rgba(0, 0, 0, 0.12)';
        context.shadowBlur = 4;
        context.shadowOffsetY = 1;
        // The same colors as an outline button
        context.fillStyle = hoveredZone.value === name ? colors['shade-darker'] : colors.background;
        context.beginPath();
        addRoundedRect(context, left, top, width, height, 7);
        context.fill();
        context.restore();
        context.strokeStyle = colors['button-border'];
        context.lineWidth = 1.5;
        context.stroke();

        context.fillStyle = colors.text;
        context.fillText(text, x - 8, y + 1);
        const arrow = left + width - 15;
        context.beginPath();
        context.moveTo(arrow, y - 4);
        context.lineTo(arrow + 4, y);
        context.lineTo(arrow, y + 4);
        context.strokeStyle = colors['gray-text'];
        context.lineWidth = 2;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.stroke();
        zoneTags.push({ name, left, top, right: left + width, bottom: top + height });
    }
    context.globalAlpha = 1;
    return moving;
}

/** While the camera moves by itself, the names already go to their place at the end */
function updateLabels() {
    const seat = seatSize.value * camera.scale;
    const rows = scene.value.zones.flatMap(z => z.blocks).flatMap(b => b.rows).flatMap((row) => {
        // A straight row is one line, a curved one several
        const points = row.points.map(toScreen);
        const step = row.curved ? 3 : points.length;
        const stops = [...points.filter((_, i) => i % step === 0), points[points.length - 1]];
        return stops.slice(1).map((to, i) => ({ from: stops[i], to, radius: seat * 0.6 }));
    });
    // Room for the arrows at the edge
    const viewRect = { left: 4, top: 4, right: size.width - 4, bottom: size.height - 4 };
    for (const { label } of labels) {
        label.below = label.element.type === SeatingMasterplanElementType.Icon ? label.element.height / 2 * camera.scale * getSignScale(label.element, camera.scale, overviewScale) : 0;
    }
    const signs = elements.value.filter(isSign).map(getScreenRect);
    // The names of the zones disappear while the camera moves to a zone
    const tags = activeZone.value === null && !atOwnSeats.value ? zoneTags : [];
    placeLabels(labels, toScreen, viewRect, rows, [...tags, ...signs, ...controlRects], isCloseUp());
}

function drawLabels(context: CanvasRenderingContext2D, elapsed: number): boolean {
    withCamera(animation?.target ?? camera, updateLabels);
    let fading = false;
    for (const placed of labels) {
        const target = placed.visible ? 1 : 0;
        const step = elapsed / 160;
        placed.opacity = target > placed.opacity ? Math.min(target, placed.opacity + step) : Math.max(target, placed.opacity - step);
        if (placed.opacity !== target) {
            fading = true;
        }
        const wanted = placed.wanted;
        placed.offset = follow(placed.offset, wanted, 1 - Math.exp(-elapsed / 90));
        if (placed.visible && (wanted.x !== placed.offset.x || wanted.y !== placed.offset.y)) {
            fading = true;
        }
        if (placed.opacity <= 0) {
            continue;
        }
        const anchor = toScreen(placed.label);
        context.globalAlpha = placed.opacity;
        context.font = getLabelFont(placed.label);
        context.lineJoin = 'round';
        context.lineWidth = 5;
        context.strokeStyle = getOutlineColor(placed.label.element, dark.value) ?? colors.background;
        context.strokeText(placed.label.text, anchor.x + placed.offset.x, anchor.y + placed.offset.y);
        context.fillStyle = colors.text;
        context.fillText(placed.label.text, anchor.x + placed.offset.x, anchor.y + placed.offset.y);
        context.globalAlpha = 1;
    }
    return fading;
}

function getLabelFont(label: MasterplanLabel) {
    return label.landmark ? `700 16px ${font}` : `600 14px ${font}`;
}

const arrowSizes = new Map<MasterplanLabel, { width: number; height: number }>();

/** Also when only a part of a large stage is in the view, but not when that part is behind the legend */
function isVisible({ element }: MasterplanLabel) {
    const [a, b, , d] = getCorners(getElementBox(element)).map(toScreen);
    const margin = 25;
    const steps = [0, 0.25, 0.5, 0.75, 1];
    return steps.some(u => steps.some((v) => {
        const x = a.x + (b.x - a.x) * u + (d.x - a.x) * v;
        const y = a.y + (b.y - a.y) * u + (d.y - a.y) * v;
        return x > margin && x < size.width - margin && y > margin && y < size.height - margin && !controlRects.some(r => x > r.left && x < r.right && y > r.top && y < r.bottom);
    }));
}

/** What stands at the edge of the view, in the last frame */
let arrowRects: Rect[] = [];
let rowLabelRects: Rect[] = [];
let controlRects: Rect[] = [];

/** Arrows at the edge of the view towards landmarks that are outside of it */
function updateArrows(detail: number) {
    const placedRects: Rect[] = [];
    arrowRects = [];
    for (const [index, landmark] of landmarks.value.entries()) {
        const element = arrows.value?.[index];
        if (!element) {
            continue;
        }
        const p = toScreen(landmark);
        // Measuring on every frame would make the browser calculate the layout again
        const { width, height } = arrowSizes.get(landmark) ?? { width: element.offsetWidth, height: element.offsetHeight };
        arrowSizes.set(landmark, { width, height });
        const outside = !isVisible(landmark);
        const visible = outside && detail > 0.5;
        element.classList.toggle('visible', visible);
        if (!outside) {
            continue;
        }

        const center = { x: size.width / 2, y: size.height / 2 };
        const dx = p.x - center.x;
        const dy = p.y - center.y;
        const maxX = center.x - width / 2 - 8;
        const maxY = center.y - height / 2 - 8;
        const t = Math.min(maxX / Math.max(1e-6, Math.abs(dx)), maxY / Math.max(1e-6, Math.abs(dy)));
        let x = center.x + dx * t;
        let y = center.y + dy * t;
        // Above the legend and the zoom buttons
        const control = controlRects.find(r => x + width / 2 > r.left - 6 && x - width / 2 < r.right + 6 && y + height / 2 > r.top - 6);
        if (control) {
            y = control.top - 8 - height / 2;
        }
        for (const other of placedRects) {
            if (Math.abs(other.top - (y - height / 2)) < height && x - width / 2 < other.right + 6 && x + width / 2 > other.left - 6) {
                x = other.right + 6 + width / 2 <= size.width - 8 ? other.right + 6 + width / 2 : other.left - 6 - width / 2;
            }
        }
        placedRects.push({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });
        if (visible) {
            arrowRects.push(placedRects.at(-1)!);
        }
        element.style.transform = `translate(${x - width / 2}px, ${y - height / 2}px)`;
        element.style.setProperty('--angle', `${Math.atan2(p.y - y, p.x - x) + Math.PI / 2}rad`);
    }
}

/** Where the small signs at the edge are now, because they move along when the plan moves */
const directions = new Map<string, Point & { opacity: number }>();

/** An icon outside of the view, such as an emergency exit: a small and light version at the edge shows where it is */
function drawDirections(context: CanvasRenderingContext2D, elapsed: number, still: boolean): boolean {
    let moving = false;
    const isZoomedIn = camera.scale > overviewScale * 1.3;
    const placed: (Point & { svg: string })[] = [];
    const signRects = elements.value.filter(isSign).map(getScreenRect);
    // Between the rows if there is room, but not while the seats move below it
    const seatRadius = seatSize.value * camera.scale / 2;
    const isNearEdge = ({ x, y }: Point) => x < 26 + seatRadius || y < 26 + seatRadius || x > size.width - 26 - seatRadius || y > size.height - 26 - seatRadius;
    const seatRects = still && isZoomedIn
        ? scene.value.seats.map(toScreen).filter(isNearEdge).map(({ x, y }) => ({ left: x - seatRadius, right: x + seatRadius, top: y - seatRadius, bottom: y + seatRadius }))
        : [];
    const center = { x: size.width / 2, y: size.height / 2 };
    const candidates = elements.value
        .filter(e => e.type === SeatingMasterplanElementType.Icon && e.showDirection)
        .map(element => ({ element, p: toScreen(element) }))
        .sort((a, b) => Math.hypot(a.p.x - center.x, a.p.y - center.y) - Math.hypot(b.p.x - center.x, b.p.y - center.y));

    for (const { element, p } of candidates) {
        // Also when only half of it would be visible
        const half = 9;
        const isOutside = p.x < half || p.y < half || p.x > size.width - half || p.y > size.height - half;
        const blocked = [...arrowRects, ...rowLabelRects, ...controlRects, ...signRects];
        let wanted = isZoomedIn && isOutside ? placeAtEdge(p, size, blocked) : null;
        const between = wanted && seatRects.length ? placeAtEdge(p, size, [...blocked, ...seatRects]) : null;
        if (wanted && between && Math.hypot(between.x - wanted.x, between.y - wanted.y) < 60) {
            wanted = between;
        }
        // The closest ones are enough, and only one of them in almost the same direction
        const same = placed.filter(other => other.svg === element.svg);
        if (wanted && (same.length >= 2 || same.some(other => Math.hypot(other.x - wanted!.x, other.y - wanted!.y) < 60))) {
            wanted = null;
        }
        if (wanted) {
            placed.push({ ...wanted, svg: element.svg });
        }

        const current = directions.get(element.id) ?? { x: 0, y: 0, opacity: 0 };
        directions.set(element.id, current);
        const target = wanted ? 1 : 0;
        if (wanted) {
            // Appears in its place, and slides along the edge from there
            Object.assign(current, follow(current, wanted, current.opacity ? 1 - Math.exp(-elapsed / 70) : 1));
            moving ||= current.x !== wanted.x || current.y !== wanted.y;
        }
        current.opacity = target > current.opacity ? Math.min(1, current.opacity + elapsed / 250) : Math.max(0, current.opacity - elapsed / 150);
        moving ||= current.opacity !== target;
        if (current.opacity > 0) {
            drawDirection(context, element, current);
        }
    }
    return moving;
}

function drawDirection(context: CanvasRenderingContext2D, element: SeatingMasterplanElement, { x, y, opacity }: Point & { opacity: number }) {
    const color = getElementColor(element, dark.value);
    context.save();
    context.translate(x, y);
    context.globalAlpha = 0.65 * opacity;

    const signSize = 17;
    context.fillStyle = isFilled(element) ? color : colors.background;
    context.beginPath();
    addRoundedRect(context, -signSize / 2, -signSize / 2, signSize, signSize, 4);
    context.fill();
    if (element.icon === 'arrow-right') {
        context.rotate(camera.rotation + toRadians(element.rotation));
    }
    drawIcon(context, element, signSize * getIconShare(element));
    context.restore();
}

// -- Setup

function loadImage(element: SeatingMasterplanElement) {
    if (!element.image) {
        return;
    }
    const image = new Image();
    image.onload = () => {
        if (dark.value && element.invertInDarkMode) {
            const factor = Math.min(1, 3000 / Math.max(element.width, element.height));
            const inverted = invertImage(image, element.width * factor, element.height * factor, getBackgroundColor(view.value));
            images.set(element.id, { image: inverted, bitmap: inverted });
            requestDraw();
            return;
        }
        // Drawn once at a fixed size, to move it without drawing the vector image again
        const bitmap = document.createElement('canvas');
        const factor = Math.min(1, 2000 / Math.max(element.width, element.height));
        bitmap.width = Math.max(1, element.width * factor);
        bitmap.height = Math.max(1, element.height * factor);
        bitmap.getContext('2d')!.drawImage(image, 0, 0, bitmap.width, bitmap.height);
        images.set(element.id, { image, bitmap });
        requestDraw();
    };
    image.src = element.image.getPathForSize(2000, undefined);
}

function prepareLabels() {
    // The fonts can be ready after the view is closed
    const context = canvas.value?.getContext('2d');
    if (!context) {
        return;
    }
    labels = allLabels.value.filter(l => !l.element.fixed).map((label) => {
        context.font = getLabelFont(label);
        return { label, width: context.measureText(label.text).width, height: 16, offset: { x: 0, y: 0 }, wanted: { x: 0, y: 0 }, candidate: 0, visible: false, opacity: 0 };
    });
}

function readColors() {
    colors = Object.fromEntries(colorNames.map((name, index) => [name, getComputedStyle(probes.value![index]).color])) as typeof colors;
    visibleColors = new Map(categoryColors.value.map((color, index) => [color, getComputedStyle(categoryProbes.value![index]).color]));
    const [r, g, b] = colors.primary.match(/[\d.]+/g)?.map(Number) ?? [];
    primaryContrast = colors.primary.startsWith('rgb') ? Colors.getContrastColor({ r, g, b }) : '#ffffff';
}

/** Not measured on the screen, because that changes while a popup opens */
function getRectInView(element: HTMLElement): Rect {
    let [left, top] = [0, 0];
    for (let e: HTMLElement | null = element; e && e !== view.value; e = e.offsetParent as HTMLElement | null) {
        left += e.offsetLeft;
        top += e.offsetTop;
    }
    return { left, top, right: left + element.offsetWidth, bottom: top + element.offsetHeight };
}

function measureControls() {
    // Its box keeps its size while it closes
    const legendRect = legend.value?.offsetWidth ? getRectInView(legend.value) : null;
    if (legendRect && !showLegend.value) {
        legendRect.right = legendRect.left + 40;
        legendRect.top = legendRect.bottom - 40;
    }
    legendSize = legendRect ? { width: legendRect.right - legendRect.left, height: legendRect.bottom - legendRect.top } : { width: 0, height: 0 };
    view.value!.style.setProperty('--legend-height', (showLegend.value ? legendSize.height : 0) + 'px');
    const zoomRect = zoomButtons.value?.offsetWidth ? getRectInView(zoomButtons.value) : null;
    if (zoomRect && size.width < 600) {
        // They still move along with the legend, so not where they are now
        const height = zoomRect.bottom - zoomRect.top;
        zoomRect.bottom = size.height - 20 - (showLegend.value ? legendSize.height : 0);
        zoomRect.top = zoomRect.bottom - height;
    }
    controlRects = [legendRect, zoomRect].filter(r => !!r);
}

function resizeCanvases() {
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    for (const element of [canvas.value, figuresCanvas.value]) {
        if (element) {
            element.width = Math.round(size.width * ratio);
            element.height = Math.round(size.height * ratio);
        }
    }
    if (lightsCanvas.value) {
        // Soft light does not need all pixels of a phone, and is drawn for every frame
        const lightsRatio = Math.min(1.5, ratio);
        lightsCanvas.value.width = Math.round(size.width * lightsRatio);
        lightsCanvas.value.height = Math.round(size.height * lightsRatio);
    }
}

let observer: ResizeObserver | null = null;

onMounted(() => {
    readColors();
    elements.value.forEach(loadImage);
    prepareLabels();
    document.fonts.ready.then(() => {
        prepareLabels();
        // The names were measured in another font until now
        zoneNames = null;
        arrowSizes.clear();
        requestDraw();
    }).catch(console.error);

    const element = canvas.value!;
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('gesturestart', onGestureStart);
    element.addEventListener('gesturechange', onGestureChange);

    observer = new ResizeObserver(() => {
        const first = !size.width;
        const follows = first || (isAtUsualCamera() && (activeZone.value === null || atOwnSeats.value));
        size = { width: view.value!.clientWidth, height: view.value!.clientHeight };
        measureControls();
        resizeCanvases();
        if (follows && animation && atOwnSeats.value) {
            showOwnSeats();
        } else if (follows) {
            animation = null;
            camera = getUsualCamera();
        }
        // The new size made the canvas empty, and a frame later that would be visible
        cancelAnimationFrame(frame);
        onFrame(performance.now());
        if (first && readonly.value) {
            // First the whole hall, so you see in which part of it the seat is
            ownSeatsTimeout = setTimeout(showOwnSeats, 900);
        }
    });
    observer.observe(view.value!);
});

onBeforeUnmount(() => {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(wheelTimeout);
    clearTimeout(ownSeatsTimeout);
});

watch([scene, selectedKeys, reservedKeys, highlightedKeys], requestDraw);
// The orders can load after the plan is visible, and then the legend becomes larger
watch([hasOccupiedSeats, hasScannedSeats], () => {
    if (!size.width) {
        return;
    }
    // Not while somebody clicks, because then another seat would be under the pointer
    const canMove = !pointers.size && isAtUsualCamera();
    measureControls();
    if (canMove && !isAtUsualCamera()) {
        stopHover();
        moveTo(getUsualCamera());
    }
}, { flush: 'post' });
watch(hasLights, () => {
    resizeCanvases();
    requestDraw();
}, { flush: 'post' });
watch(categoryColors, () => {
    readColors();
    requestDraw();
}, { flush: 'post' });
watch(dark, () => {
    readColors();
    elements.value.filter(e => e.invertInDarkMode).forEach(loadImage);
    requestDraw();
}, { flush: 'post' });

// Drops seats that are not available anymore
if (props.amount) {
    const valid = props.seats.filter(seat => props.seatingPlan.isValidSeat(seat, props.reservedSeats));
    if (valid.length !== props.seats.length || valid.length > props.amount) {
        props.setSeats?.(valid.slice(0, props.amount));
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.seating-masterplan-box {
    display: flex;
    flex-direction: column;
    flex-grow: 1;
    min-height: 0;

    > .view {
        container-type: size;
        position: relative;
        flex-grow: 1;
        min-height: 300px;
        margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
        overflow: hidden;
        user-select: none;
        -webkit-user-select: none;

        > canvas {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            touch-action: none;
            cursor: grab;
        }

        &.pointing > canvas {
            cursor: pointer;
        }

        &.dragging > canvas {
            cursor: grabbing;
        }
    }

    .landmark-arrow {
        position: absolute;
        left: 0;
        top: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 12px 0 10px;
        border-radius: 15px;
        background: $color-background;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
        color: $color-dark;
        font-size: 13px;
        font-weight: $font-weight-semibold;
        white-space: nowrap;
        cursor: pointer;
        opacity: 0;
        visibility: hidden;
        transition: opacity 0.2s, visibility 0.2s;

        &.visible {
            opacity: 1;
            visibility: visible;
        }

        > svg {
            width: 13px;
            height: 13px;
            fill: none;
            stroke: currentColor;
            stroke-width: 2;
            stroke-linecap: round;
            stroke-linejoin: round;
            transform: rotate(var(--angle, 0rad));
        }
    }

    .legend {
        position: absolute;
        left: 15px;
        bottom: 15px;
        max-width: calc(100% - 30px);
        // The plan can still be moved from here
        pointer-events: none;
        // Follows the shape of the box while it closes
        filter: drop-shadow(0 0 0.7px $color-border-shade) drop-shadow(0 2px 5px rgba(0, 0, 0, 0.13));

        @container (max-width: 599px) {
            left: 10px;
            bottom: 10px;
            max-width: calc(100% - 20px);
        }

        // Nothing to explain
        &:not(:has(.seat-category-legend)) {
            display: none;
        }

        button {
            pointer-events: auto;
        }
    }

    .legend-box {
        --legend-duration: 0.32s;

        position: relative;
        min-height: 40px;
        background: $color-background;
        clip-path: inset(0 0 0 0 round 10px);
        transition: clip-path var(--legend-duration) cubic-bezier(0.3, 0, 0.1, 1);

        @media (prefers-reduced-motion: reduce) {
            --legend-duration: 0s;
        }

        > .legend-content {
            display: flex;
            align-items: flex-start;
            transition: opacity calc(var(--legend-duration) / 2) calc(var(--legend-duration) / 3);

            > .seat-category-legend {
                flex-grow: 1;
                min-width: 0;
            }

            > .close-legend {
                flex: none;
                display: flex;
                align-items: center;
                justify-content: center;
                width: 32px;
                height: 34px;
                opacity: 0.6;

                &:hover, &:focus-visible {
                    opacity: 1;
                }

                // The icon is a circle that becomes darker, so it needs no background
                &::after {
                    display: none;
                }
            }
        }

        > .open-legend {
            position: absolute;
            left: 0;
            bottom: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            width: 40px;
            height: 40px;
            opacity: 0;
            pointer-events: none;
            transition: opacity calc(var(--legend-duration) / 2);

            &:hover {
                background: $color-background-shade;
            }
        }
    }

    // Becomes a button in its own corner
    .legend.closed > .legend-box {
        clip-path: inset(calc(100% - 40px) calc(100% - 40px) 0 0 round 10px);

        > .legend-content {
            opacity: 0;
            transition-delay: 0s;
        }

        > .open-legend {
            opacity: 1;
            pointer-events: auto;
            transition-delay: calc(var(--legend-duration) / 2);
        }
    }

    .zoom-buttons {
        position: absolute;
        right: 15px;
        bottom: 15px;
        display: flex;
        flex-direction: column;
        border-radius: 10px;
        overflow: hidden;
        background: $color-background;
        border: $border-width-thin solid $color-border;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1), 0 2px 8px rgba(0, 0, 0, 0.14);

        // The legend takes the whole width below it
        @container (max-width: 599px) {
            right: 10px;
            bottom: calc(var(--legend-height, 0px) + 20px);
            transition: bottom 0.32s cubic-bezier(0.3, 0, 0.1, 1);
        }

        // One control with two equal halves, like the zoom buttons of maps
        > button {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 40px;
            height: 40px;

            &:hover {
                background: $color-background-shade;
            }

            & + button {
                border-top: $border-width-thin solid $color-border;
            }
        }

        // Two fingers zoom and turn on a touch screen
        @media (pointer: coarse) {
            display: none;
        }
    }

    .seat-tooltip {
        position: absolute;
        left: 0;
        top: 0;
        padding: 6px 10px;
        border-radius: 7px;
        background: $color-dark;
        color: $color-background;
        font-size: 13px;
        font-weight: $font-weight-medium;
        white-space: nowrap;
        pointer-events: none;
    }

    .free-count {
        color: $color-gray-text;
        font-weight: $font-weight-default;
    }

    .probe {
        display: none;

        &.text { color: $color-dark; }
        &.gray-text { color: $color-gray-text; }
        &.border { color: $color-border; }
        &.button-border { color: $color-border-shade; }
        &.background { color: $color-background; }
        &.shade { color: $color-background-shade; }
        &.shade-darker { color: $color-background-shade-darker; }
        &.primary { color: $color-primary; }
        &.category { @include color-on-background(var(--color)); }
    }
}
</style>
