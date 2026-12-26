import { BottomSheetGesture } from './BottomSheetGesture.js';
import { animationStep, endOfMotion, positionAt, timelineTime, type SheetMotion } from './sheetMotion.js';

/** How far each covered sheet sticks out above the sheet on top of it, in px. */
const peek = 10;
/** How much narrower each covered sheet is on both sides, in px, when the surface does not say so (see BottomSheetSurface). */
const defaultInset = 16;
/** At most this many covered sheets are visible. Deeper ones lie behind them. */
const visibleDepth = 2;

export type BottomSheetStackElements = {
    /** Moves and scales a covered sheet, around the element that BottomSheet.vue moves itself. */
    stack?: HTMLElement | null;
    backdrop: HTMLElement | null;
    shade?: HTMLElement | null;
    shadow?: HTMLElement | null;
    stackInset?: number;
    handle: HTMLElement | null;
};

/** How BottomSheet.vue draws one sheet: the same numbers as in the styles and animations of its surface. */
export class BottomSheetStackEntry {
    /** Size of the surface without transforms. */
    height = 0;
    width = 0;
    /** Pixels below (or, negative, above) where it rests, while no `motion` runs. */
    position = Number.POSITIVE_INFINITY;
    /** Opens, closes or springs back. */
    motion: SheetMotion | null = null;
    /** Moves the sheet lower than its height, while that height changes for a push, a pop or loaded content. */
    sizeMotion: SheetMotion | null = null;
    /** The same, while it follows the keyboard. */
    keyboardMotion: SheetMotion | null = null;

    constructor(readonly getElements: () => BottomSheetStackElements | null) {}

    /** The visible height and the position at `time`. */
    drawnAt(time: number) {
        const lower = [this.sizeMotion, this.keyboardMotion].reduce((sum, motion) => sum + (motion ? positionAt(motion, time) : 0), 0);
        return {
            width: this.width,
            height: this.height - lower,
            position: this.motion ? positionAt(this.motion, time) : this.position,
        };
    }

    endOfAnimation() {
        return Math.max(0, ...[this.motion, this.sizeMotion, this.keyboardMotion].map(motion => motion ? endOfMotion(motion) : 0));
    }
}

export type BottomSheetLayout = { y: number; scale: number; shade: number; shadow: number; handle: number; opacity: number; backdrop: number };

/**
 * Where every sheet lies, from the lowest to the top one. A covered sheet follows the top of the sheets above it, whatever
 * their heights are, and moves along while one of them opens, closes or is dragged. Only the lowest sheet has a visible
 * backdrop, and only the lowest visible one the large shadow, so neither gets darker with every sheet.
 */
export function layoutBottomSheets(sheets: { width: number; height: number; position: number }[], inset = defaultInset): BottomSheetLayout[] {
    const open = sheets.map(sheet => 1 - (sheet.height > 0 ? BottomSheetGesture.progressAt(sheet.position, sheet.height) : 1));
    const layouts = sheets.map((sheet, index) => {
        let depth = 0;
        let top = sheet.height;
        for (let above = index + 1; above < sheets.length; above++) {
            depth += open[above];
            // A sheet that bounces past its top takes the sheets below it along
            const stretch = Math.max(0, -sheets[above].position);
            const target = sheets[above].height + stretch + Math.min(depth, visibleDepth) * peek;
            top += (target - top) * open[above];
        }
        const visible = Math.min(depth, visibleDepth);
        const scale = sheet.width > 0 ? 1 - visible * 2 * inset / sheet.width : 1;
        return {
            // Scaled around the bottom of the screen
            y: sheet.height * scale - top,
            scale,
            shade: visible / visibleDepth,
            handle: 1 - Math.min(1, depth),
            // Completely behind another covered sheet. While the top sheet closes, it comes out from behind it.
            opacity: depth > visibleDepth + 0.999 ? 0 : 1,
            backdrop: index === 0 ? Math.max(...open) : 0,
        };
    });
    return layouts.map((layout, index) => ({ ...layout, shadow: index === 0 ? 1 : 1 - layouts[index - 1].opacity }));
}

/** Draws the layout: at once while a finger drags, and as Web Animations next to the animations of the sheets. */
export class BottomSheetStack {
    private entries: BottomSheetStackEntry[] = [];
    private animations: Animation[] = [];

    add(entry: BottomSheetStackEntry) {
        this.entries.push(entry);
        this.update();
    }

    remove(entry: BottomSheetStackEntry) {
        this.entries = this.entries.filter(e => e !== entry);
        this.update();
    }

    /** Draws the sheets as their entries say. Call it after a change of an entry. */
    update() {
        const time = timelineTime();
        const end = Math.max(0, ...this.entries.map(entry => entry.endOfAnimation()));
        const previous = this.animations;
        this.animations = [];
        if (end > time) {
            this.animate(time, end);
        }
        this.write(Math.max(time, end));
        for (const animation of previous) {
            animation.onfinish = null;
            animation.cancel();
        }
    }

    private layoutAt(time: number) {
        return layoutBottomSheets(
            this.entries.map(entry => entry.drawnAt(time)),
            this.entries[0]?.getElements()?.stackInset,
        );
    }

    private write(time: number) {
        const layouts = this.layoutAt(time);
        for (const [index, entry] of this.entries.entries()) {
            for (const [element, style] of stylesOf(entry, layouts[index])) {
                Object.assign(element.style, style);
            }
        }
    }

    private animate(time: number, end: number) {
        const frames = Array.from({ length: Math.ceil((end - time) / animationStep) + 1 }, (_, index) => this.layoutAt(time + index * animationStep));
        for (const [index, entry] of this.entries.entries()) {
            const keyframes = new Map<HTMLElement, Record<string, string>[]>();
            for (const frame of frames) {
                for (const [element, style] of stylesOf(entry, frame[index])) {
                    const styles = keyframes.get(element) ?? [];
                    styles.push(style);
                    keyframes.set(element, styles);
                }
            }
            for (const [element, styles] of keyframes) {
                const first = JSON.stringify(styles[0]);
                if (styles.length < 2 || styles.every(style => JSON.stringify(style) === first)) {
                    continue;
                }
                const animation = element.animate(styles, { duration: (styles.length - 1) * animationStep, easing: 'linear', fill: 'both' });
                animation.startTime = time;
                this.animations.push(animation);
            }
        }
        const last = this.animations.at(-1);
        if (last) {
            last.onfinish = () => this.update();
        }
    }
}

function stylesOf(entry: BottomSheetStackEntry, layout: BottomSheetLayout): [HTMLElement, Record<string, string>][] {
    const elements = entry.getElements();
    if (!elements) {
        return [];
    }
    const { stack, backdrop, shade, shadow, handle } = elements;
    const styles: [HTMLElement | null | undefined, Record<string, string>][] = [
        [stack, { transform: layout.scale === 1 ? 'none' : `translate3d(0, ${layout.y}px, 0) scale(${layout.scale})`, opacity: String(layout.opacity) }],
        [backdrop, { opacity: String(layout.backdrop) }],
        [shade, { opacity: String(layout.shade) }],
        [shadow, { opacity: String(layout.shadow) }],
        [stack ? handle : null, { opacity: String(layout.handle) }],
    ];
    return styles.filter((style): style is [HTMLElement, Record<string, string>] => !!style[0]);
}
