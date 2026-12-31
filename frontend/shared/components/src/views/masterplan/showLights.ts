import type { SeatingMasterplanElement } from '@stamhoofd/structures';
import { Colors } from '@stamhoofd/utility';

/** Half the width of a beam at its end, and how far that end swings to both sides, in parts of the distance between two lamps */
const beamRadius = 0.42;
const swing = 0.75;

/** The light at the lamp, halfway and at the end */
const strengths = [1, 0.6, 0];

/** Usual color of the light: visible on white, and almost white on a dark background */
export const showLightsColor = '#ffc94d';

/** The lamp of a beam, and how far the beam moves sideways on its way down */
type Beam = { x: number; slope: number };

/**
 * Lamps next to each other at the top of the element. The outer beams reach the bottom corners at their widest swing. The number
 * of lamps does not change when the whole plan is scaled, because the width of a line is scaled too.
 */
function getLamps({ width, lineWidth }: SeatingMasterplanElement) {
    const outside = 2 * (beamRadius + swing) - 1;
    const count = Math.max(1, Math.min(24, Math.round(width / (12 * lineWidth) - outside)));
    return { count, distance: width / (count + outside) };
}

/** Every lamp swings in its own rhythm. At 0 seconds they are where they stand on a plan that does not move. */
export function getBeams(element: SeatingMasterplanElement, seconds: number): Beam[] {
    const { count, distance } = getLamps(element);
    return Array.from({ length: count }, (_, i) => ({
        x: (i - (count - 1) / 2) * distance,
        slope: Math.sin(seconds * 1.3 + i * 1.3 + 0.6) * swing * distance / element.height,
    }));
}

/** The shape of a beam that shines straight down from (0, 0) */
export function getBeamPath(element: SeatingMasterplanElement) {
    const radius = getLamps(element).distance * beamRadius;
    return `M0 0L${-radius} ${element.height}H${radius}Z`;
}

/**
 * The colors from the lamp to the end of a beam. On a light background it is the chosen color, but never as light as the background.
 * In dark mode a soft color becomes almost white, like real light, and a strong one stays strong.
 */
export function getBeamColors(color: string, dark: boolean) {
    const { h, s, l } = Colors.hexToHSL(color);
    const light = Colors.hslToHex({ h, s, l: dark ? Math.max(60, Math.min(93, 2 * l - 38)) : Math.min(78, l) });
    return strengths.map((strength, i) => ({
        offset: i / (strengths.length - 1),
        color: light + Math.round(strength * (dark ? 0.6 : 0.75) * 255).toString(16).padStart(2, '0'),
    }));
}
