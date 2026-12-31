import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    NumberDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';

import { Image } from './files/Image.js';
import { upgradePriceFrom2To4DecimalPlaces } from './upgradePriceFrom2To4DecimalPlaces.js';
import type { Product } from './webshops/Product.js';
import type { Webshop, WebshopPreview } from './webshops/Webshop.js';
import { TranslatedString } from './TranslatedString.js';

export class SeatingSizeConfiguration {
    seatWidth = 30;
    seatHeight = 30;
    seatXSpacing = 10;
    seatYSpacing = 10;

    constructor(config?: Partial<SeatingSizeConfiguration>) {
        Object.assign(this, config);
    }
}

export enum SeatMarkings {
    /**
     * A place for a wheelchair. Seating plans without a masterplan also use it for people that have trouble walking.
     */
    DisabledPerson = 'dp',

    /**
     * A normal seat that is easy to reach, for people that have trouble walking or can not use stairs. Only with a masterplan.
     */
    LimitedMobility = 'lm',
}

export enum SeatType {
    Seat = 's',
    Space = 'sp',
}

type Size = {
    width: number;
    height: number;
};

// Note: we don't use ids for seats and rows
// 1. To make changes easier (human understandable if seats are moved added or removed)
// 2. To avoid creating huge objects that take a lot of space in the database/network requests

export class SeatingPlanSeat extends AutoEncoder {
    /**
     * Name of the seat.
     * E.g. '1'
     */
    @field({ decoder: StringDecoder, field: 'l' })
    label = '';

    /**
     * id of the category of this seat
     */
    @field({ decoder: StringDecoder, field: 'c', optional: true, nullable: true })
    category: string | null;

    /**
     * Default block width = 2, which equals 1 seat. An aisle can have any width.
     */
    @field({ decoder: IntegerDecoder, field: 'w', optional: true })
    @field({
        decoder: NumberDecoder,
        field: 'w',
        optional: true,
        version: 434,
        downgrade: (width: number) => Math.max(1, Math.round(width)),
    })
    blockWidth = 2;

    /**
     * Grow factor (automatically increase width of seat)
     */
    @field({ decoder: IntegerDecoder, field: 'g', optional: true })
    grow = 0;

    @field({ decoder: new EnumDecoder(SeatType), field: 't', optional: true })
    type = SeatType.Seat;

    @field({ decoder: new ArrayDecoder(new EnumDecoder(SeatMarkings)), optional: true, field: 'm' })
    @field({
        decoder: new ArrayDecoder(new EnumDecoder(SeatMarkings)),
        optional: true,
        field: 'm',
        version: 434,
        // Older versions can not read this marking
        downgrade: (markings: SeatMarkings[]) =>
            markings.filter((m) => m !== SeatMarkings.LimitedMobility),
    })
    markings: SeatMarkings[] = [];

    get isSpace() {
        return this.type === SeatType.Space;
    }

    /**
     * For whom this seat is meant, when it is not for everybody
     */
    get accessibility(): SeatMarkings | null {
        return this.isValidSeat ? (this.markings[0] ?? null) : null;
    }

    get isValidSeat() {
        return this.type === SeatType.Seat && this.label !== '';
    }

    // Cached drawing position
    x = 0;
    y = 0;
    width = 0;
    height = 0;

    setPosition(x: number, y: number, width: number, height: number) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
    }

    // Unique id for rendering
    uuid = uuidv4();
}

export class SeatingPlanRow extends AutoEncoder {
    /**
     * Name of the row
     * E.g. 'A'
     */
    @field({ decoder: StringDecoder, field: 'l' })
    label = '';

    @field({ decoder: new ArrayDecoder(SeatingPlanSeat), field: 's' })
    seats: SeatingPlanSeat[] = [];

    get seatCount() {
        let count = 0;
        for (const seat of this.seats) {
            if (seat.isValidSeat) {
                count += 1;
            }
        }
        return count;
    }

    getWidth(config: SeatingSizeConfiguration) {
        if (this.seats.length === 0) {
            return config.seatWidth;
        }

        let width = -config.seatXSpacing;
        for (const seat of this.seats) {
            width +=
                (config.seatWidth * seat.blockWidth) / 2 +
                config.seatXSpacing +
                Math.floor((config.seatXSpacing * (seat.blockWidth - 2)) / 2);
        }
        return width;
    }

    getGrow() {
        let grow = 0;
        for (const seat of this.seats) {
            grow += seat.grow;
        }
        return grow;
    }

    // Cached drawing positions
    x = 0;
    y = 0;
    height = 0;
    width = 0;

    setPosition(x: number, y: number, width: number, height: number) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
    }

    // Unique id for rendering
    uuid = uuidv4();
}

export class SeatingPlanSection extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    /**
     * Name of the section (optional if only section)
     */
    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    name = TranslatedString.create();

    @field({ decoder: new ArrayDecoder(SeatingPlanRow) })
    rows: SeatingPlanRow[] = [];

    get seatCount() {
        let count = 0;
        for (const row of this.rows) {
            count += row.seatCount;
        }
        return count;
    }

    calculateMinimumWidth() {
        let minWidth = 20;

        for (const row of this.rows) {
            for (const seat of row.seats) {
                if (seat.isValidSeat) {
                    // Check length
                    const width = seat.label.length * 10;
                    if (width > minWidth) {
                        minWidth = width;
                    }
                }
            }
        }

        return minWidth;
    }

    correctSizeConfig(config: SeatingSizeConfiguration) {
        const minWidth = this.calculateMinimumWidth();
        if (config.seatWidth < minWidth) {
            config.seatWidth = minWidth;
        }
        if (config.seatHeight < config.seatWidth) {
            config.seatHeight = config.seatWidth;
        }
    }

    calculateSize(config: SeatingSizeConfiguration): Size {
        const size = {
            width: config.seatWidth * 10, // = minimum width
            height:
                this.rows.length * config.seatHeight + config.seatYSpacing * (this.rows.length - 1),
        };

        for (const row of this.rows) {
            size.width = Math.max(size.width, row.getWidth(config));
        }

        return size;
    }

    updatePositions(config: SeatingSizeConfiguration) {
        const size = this.calculateSize(config);

        let y = 0;
        for (const row of this.rows) {
            const rowWidth = row.getWidth(config);
            const rowGrow = row.getGrow();
            const rowX = rowGrow > 0 ? 0 : size.width / 2 - rowWidth / 2;
            const rowY = y;
            let x = rowX;

            for (const seat of row.seats) {
                const w =
                    (config.seatWidth * seat.blockWidth) / 2 +
                    Math.floor((config.seatXSpacing * (seat.blockWidth - 2)) / 2) +
                    (rowGrow > 0
                        ? Math.max(0, (seat.grow * (size.width - rowWidth)) / rowGrow)
                        : 0);
                seat.setPosition(x, y, w, config.seatHeight);
                x += w + config.seatXSpacing;
            }

            y += config.seatHeight;
            row.setPosition(rowX, rowY, rowGrow > 0 ? size.width : rowWidth, y - rowY);

            // Add spacing
            y += config.seatYSpacing;
        }
    }
}

export class SeatingPlanCategory extends AutoEncoder {
    /**
     * On creation, choose a short id, to reduce the size of the seating plan
     */
    @field({ decoder: StringDecoder })
    id: string;

    /**
     * Name of the category
     */
    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    name = TranslatedString.create();

    /**
     * Price added (can be negative) is always in cents, to avoid floating point errors
     */
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    price = 0;

    /**
     * Only allow ordering by administrators
     */
    @field({ decoder: BooleanDecoder, version: 218 })
    adminOnly = false;

    /**
     * Chosen color as a hex code. Read SeatingPlan.getCategoryColor instead: it picks a color when this is null.
     */
    @field({ decoder: StringDecoder, nullable: true, version: 432 })
    color: string | null = null;
}

/**
 * Distances on the masterplan have no real unit, as most plans are not to scale: two normal seats next to each other are 30 apart. This is the
 * distance between the dots of the grid, two seats next to each other.
 */
export const seatingGridSize = 62;

/**
 * Where a zone stands on the masterplan. The zone keeps its own rows and seats: only its place and real size are here.
 */
export class SeatingMasterplanZone extends AutoEncoder {
    @field({ decoder: StringDecoder })
    sectionId: string;

    /**
     * Position of the middle of the front edge (the side of the stage), so extra rows at the back move nothing.
     */
    @field({ decoder: NumberDecoder })
    x = 0;

    @field({ decoder: NumberDecoder })
    y = 0;

    /**
     * Clockwise, in degrees. At 0 the zone looks up.
     */
    @field({ decoder: NumberDecoder })
    rotation = 0;

    /**
     * Curved rows: distance from the front edge to the middle of the circle, which is in front of the zone. Rows further back
     * are longer. Straight rows when null.
     */
    @field({ decoder: NumberDecoder, nullable: true })
    radius: number | null = null;

    /**
     * Slanted rows, in degrees clockwise: how far the rows are turned while the sides of the zone keep their direction. Not
     * used for curved rows.
     */
    @field({ decoder: NumberDecoder })
    skew = 0;

    /**
     * Size of the block of seats, without a margin. The seats fill it: the width decides how large they are, and the height how
     * far the rows are apart. The width is the length of the front edge, also when it is curved.
     */
    @field({ decoder: NumberDecoder })
    width = 620;

    @field({ decoder: NumberDecoder })
    height = 372;

    /**
     * Space between two seats next to each other, as a percentage of the width of a seat
     */
    @field({ decoder: NumberDecoder })
    seatGap = 12;

    /**
     * Shows a table: in the middle of the circle when one row goes around it, otherwise between every two rows, which then look at
     * each other instead of both to the front.
     */
    @field({ decoder: BooleanDecoder, ...NextVersion })
    hasTable = false;

    /**
     * The rows go around the whole circle, so the last seat of a row stands next to the first one
     */
    get isFullCircle() {
        return isFullCircle(this);
    }
}

export function isFullCircle({ width, radius }: { width: number; radius: number | null }) {
    // Not exactly, because the numbers are rounded
    return radius !== null && width / radius > 2 * Math.PI - 0.01;
}

export enum SeatingMasterplanElementType {
    Image = 'image',
    Rectangle = 'rectangle',
    Ellipse = 'ellipse',
    Line = 'line',
    Stairs = 'stairs',
    Text = 'text',
    Icon = 'icon',

    /**
     * Moving beams of light, that shine from the top of the element to the bottom. Its width decides how many there are.
     */
    ShowLights = 'lights',
}

export enum SeatingMasterplanLabelVisibility {
    Always = 'always',
    ZoomedIn = 'zoomed',
}

export class SeatingMasterplanPoint extends AutoEncoder {
    @field({ decoder: NumberDecoder })
    x = 0;

    @field({ decoder: NumberDecoder })
    y = 0;

    /**
     * How far the line to the next corner bends: 0 is straight, 1 is half a circle clockwise and -1 half a circle the other way
     */
    @field({ decoder: NumberDecoder })
    bulge = 0;
}

/**
 * An image, figure or text on the masterplan. Its label finds its own place around the middle of the element.
 */
export class SeatingMasterplanElement extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: new EnumDecoder(SeatingMasterplanElementType) })
    type = SeatingMasterplanElementType.Rectangle;

    @field({ decoder: Image, nullable: true })
    image: Image | null = null;

    /**
     * Middle of the element
     */
    @field({ decoder: NumberDecoder })
    x = 0;

    @field({ decoder: NumberDecoder })
    y = 0;

    @field({ decoder: NumberDecoder })
    width = 186;

    @field({ decoder: NumberDecoder })
    height = 124;

    @field({ decoder: NumberDecoder })
    rotation = 0;

    /**
     * Slanted, in degrees: the sides keep their direction, like the skew of a zone
     */
    @field({ decoder: NumberDecoder })
    skew = 0;

    /**
     * An image, icon or show lights that are mirrored from left to right. Other elements change their own shape.
     */
    @field({ decoder: BooleanDecoder })
    mirrored = false;

    @field({ decoder: StringDecoder })
    color = '#e4e4e7';

    /**
     * Only the outline is drawn when this is false. An open line and stairs are never filled.
     */
    @field({ decoder: BooleanDecoder })
    filled = true;

    /**
     * Also decides how far the lamps of show lights are apart, because it is scaled together with the whole plan
     */
    @field({ decoder: NumberDecoder })
    lineWidth = 6.2;

    /**
     * Rounded corners of a rectangle, as a percentage of half its shortest side
     */
    @field({ decoder: NumberDecoder })
    roundness = 6;

    /**
     * The corners of a line, around the middle of the element
     */
    @field({ decoder: new ArrayDecoder(SeatingMasterplanPoint) })
    points: SeatingMasterplanPoint[] = [];

    /**
     * The last corner of a line is connected to the first one
     */
    @field({ decoder: BooleanDecoder })
    closed = false;

    /**
     * Only visible while drawing the masterplan, such as a floor plan to trace
     */
    @field({ decoder: BooleanDecoder })
    onlyInEditor = false;

    /**
     * An image that is mostly white: light and dark are swapped in dark mode, the colors stay
     */
    @field({ decoder: BooleanDecoder })
    invertInDarkMode = false;

    /**
     * Drawn above the seats instead of below them
     */
    @field({ decoder: BooleanDecoder })
    overlay = false;

    @field({ decoder: BooleanDecoder })
    locked = false;

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    label = TranslatedString.create();

    @field({ decoder: new EnumDecoder(SeatingMasterplanLabelVisibility) })
    labelVisibility = SeatingMasterplanLabelVisibility.Always;

    /**
     * An arrow points to it when it is outside of the screen
     */
    @field({ decoder: BooleanDecoder })
    landmark = false;

    /**
     * Only for a text: a part of the drawing, that stays on its place. Its height decides how large it is. Otherwise it always has
     * the same size on the screen, and moves away from the seats.
     */
    @field({ decoder: BooleanDecoder })
    fixed = false;

    /**
     * Name in the icon set of Stamhoofd, only for an icon. Empty for an own icon.
     */
    @field({ decoder: StringDecoder })
    icon = '';

    /**
     * Markup of the icon, also for one of the icon set. It can come from a user: only draw it with parseSvgIcon.
     */
    @field({ decoder: StringDecoder })
    svg = '';

    /**
     * Only for an icon or fixed text: becomes larger and smaller together with the plan. Otherwise it keeps the size that it has
     * when the whole plan is visible.
     */
    @field({ decoder: BooleanDecoder })
    scales = false;

    /**
     * Only for an icon: when it is outside of the screen, a small version at the edge shows in which direction it is
     */
    @field({ decoder: BooleanDecoder })
    showDirection = false;
}

export class SeatingMasterplan extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(SeatingMasterplanZone) })
    zones: SeatingMasterplanZone[] = [];

    /**
     * From back to front
     */
    @field({ decoder: new ArrayDecoder(SeatingMasterplanElement) })
    @field({
        decoder: new ArrayDecoder(SeatingMasterplanElement),
        ...NextVersion,
        // Older versions can not read this type
        downgrade: (elements: SeatingMasterplanElement[]) =>
            elements.filter((e) => e.type !== SeatingMasterplanElementType.ShowLights),
    })
    elements: SeatingMasterplanElement[] = [];
}

export class SeatingPlan extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    /**
     * Name of the venue
     */
    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: BooleanDecoder, version: 215 })
    requireOptimalReservation = true;

    @field({ decoder: new ArrayDecoder(SeatingPlanSection) })
    sections: SeatingPlanSection[] = [SeatingPlanSection.create({})];

    @field({ decoder: new ArrayDecoder(SeatingPlanCategory), version: 214 })
    categories: SeatingPlanCategory[] = [];

    @field({ decoder: SeatingMasterplan, nullable: true, version: 434 })
    masterplan: SeatingMasterplan | null = null;

    /**
     * What customers have to confirm when they choose a place for a wheelchair. Empty for the default text.
     */
    @field({ decoder: StringDecoder, version: 434 })
    @field(TranslatedString.field({ ...NextVersion }))
    wheelchairPolicy = TranslatedString.create();

    /**
     * The same for a seat for people that have trouble walking
     */
    @field({ decoder: StringDecoder, version: 434 })
    @field(TranslatedString.field({ ...NextVersion }))
    limitedMobilityPolicy = TranslatedString.create();

    /**
     * The kinds of accessible seats in this hall
     */
    get accessibility(): SeatMarkings[] {
        const used = new Set(
            this.sections.flatMap((s) =>
                s.rows.flatMap((r) => r.seats.map((seat) => seat.accessibility)),
            ),
        );
        return Object.values(SeatMarkings).filter((m) => used.has(m));
    }

    getAccessibility(reserved: ReservedSeat): SeatMarkings | null {
        return this.getSeat(reserved)?.accessibility ?? null;
    }

    /**
     * The masterplan for customers. Without it while some zones have no place yet, because these seats could not be chosen.
     */
    get completeMasterplan() {
        const { masterplan } = this;
        return masterplan &&
            this.sections.every(
                (s) => !s.seatCount || masterplan.zones.some((z) => z.sectionId === s.id),
            )
            ? masterplan
            : null;
    }

    get seatCount() {
        let count = 0;
        for (const section of this.sections) {
            count += section.seatCount;
        }
        return count;
    }

    /**
     * A short id for a new category. Skips the ids of deleted categories that seats still have: otherwise the new category
     * would get those seats, with its price.
     *
     * @param deletedIds ids of deleted categories that seats don't have now, but can get back when a change is undone
     */
    getNewCategoryId(deletedIds: Iterable<string> = []): string {
        const usedIds = new Set<string | null>([
            ...this.categories.map((c) => c.id),
            ...deletedIds,
        ]);
        for (const seat of this.sections.flatMap((s) => s.rows).flatMap((r) => r.seats)) {
            usedIds.add(seat.category);
        }

        let id = this.categories.length + 1;
        while (usedIds.has(id.toString())) {
            id++;
        }
        return id.toString();
    }

    get adminSeatCount() {
        let count = 0;
        for (const section of this.sections) {
            for (const row of section.rows) {
                for (const seat of row.seats) {
                    if (seat.isValidSeat) {
                        const category = this.categories.find((c) => c.id === seat.category);
                        if (category && category.adminOnly) {
                            count += 1;
                        }
                    }
                }
            }
        }
        return count;
    }

    isAdminSeat(s: ReservedSeat) {
        const seat = this.getSeat(s);
        if (!seat) {
            return false;
        }
        const category = this.categories.find((c) => c.id === seat.category);
        if (category && category.adminOnly) {
            return true;
        }
        return false;
    }

    getSeat(s: ReservedSeat): SeatingPlanSeat | null {
        for (const section of this.sections) {
            if (section.id === s.section) {
                for (const row of section.rows) {
                    if (row.label === s.row) {
                        for (const seat of row.seats) {
                            if (seat.label === s.seat && seat.isValidSeat) {
                                return seat;
                            }
                        }
                    }
                }
            }
        }
        return null;
    }

    getCategoryName(seat: ReservedSeat): string | null {
        if (this.categories.length <= 1) {
            return null;
        }

        const s = this.getSeat(seat);
        if (s) {
            const c = this.categories.find((c) => c.id === s.category);
            if (c && c.name.length > 0) {
                return c.name.toString();
            }
        }
        return null;
    }

    /**
     * The chosen color of the category, or an automatic one, as a hex code.
     *
     * Empty for the first category when it has no extra price, and for deleted categories. Every other category has a
     * color. The automatic colors repeat from the ninth category.
     */
    getCategoryColor(categoryId: string): string {
        const index = this.categories.findIndex((c) => c.id === categoryId);
        if (index === -1) {
            return '';
        }
        const chosenColor = this.categories[index].color;
        if (chosenColor) {
            return chosenColor;
        }
        if (index === 0) {
            return this.categories[0].price === 0 ? '' : '#15c16b';
        }

        // No blue: that is the default color of a selected seat. Most are the colors of the design system, as hex codes to
        // calculate the contrast with the text on them.
        const colors = [
            '#8b17ff',
            '#ff17b2',
            '#ffaa00',
            '#00a8c6',
            '#f0153d',
            '#b36b36',
            '#7f9300',
        ];
        return colors[(index - 1) % colors.length];
    }

    getSeatColor(seat: SeatingPlanSeat) {
        if (!seat.isValidSeat) {
            return '';
        }
        if (seat.category) {
            return this.getCategoryColor(seat.category);
        }
        return '';
    }

    isValidSeat(s: ReservedSeat, reservedSeats?: ReservedSeat[], allowedSeats?: ReservedSeat[]) {
        for (const section of this.sections) {
            if (section.id === s.section) {
                for (const row of section.rows) {
                    if (row.label === s.row) {
                        for (const seat of row.seats) {
                            if (seat.label === s.seat && seat.isValidSeat) {
                                if (reservedSeats) {
                                    // We count the elements, because it is possible a seat is reserved multiple times (due to a previous bug)
                                    const isReservedCount = reservedSeats.filter((s2) =>
                                        s2.equals(s),
                                    ).length;
                                    if (isReservedCount > 0) {
                                        if (allowedSeats) {
                                            const isAllowedCount = allowedSeats.filter((s2) =>
                                                s2.equals(s),
                                            ).length;
                                            return isAllowedCount >= isReservedCount;
                                        }
                                        return false;
                                    }
                                }

                                return true;
                            }
                        }
                    }
                }
            }
        }
        return false;
    }

    adjustSeatsForBetterFit(
        selectedSeats: ReservedSeat[],
        reservedSeats: ReservedSeat[],
        allowedSeats: ReservedSeat[] = [],
        asAdmin = false,
    ): ReservedSeat[] | null {
        // A seat is valid if it is next to a different reserved seat.
        // If above is not true, then it can also be invalid if there is one seat between the next reserved seat
        // Otherwise it is valid

        // Algo steps:
        // 1. Loop each row
        // 2. Check if the seat is taken or a space
        // 3. Count empty seats in a row
        // If we find first selected seat, and empty seats count === 1, then mark that previous seat as 'should be reserved'
        // If we find an empty space, and 'should be reserved' is set, then move the last selected seat to that space
        // If we find a reserved seat of space, then reset 'should be reserved'
        let adjustedSeats = [...selectedSeats];
        let didChange = false;

        const toReservedSeat = (
            section: SeatingPlanSection,
            row: SeatingPlanRow,
            seat: SeatingPlanSeat,
        ) => ReservedSeat.create({ section: section.id, row: row.label, seat: seat.label });
        // Never moved: another seat would not be suited for this person
        const isSelected = (seat: SeatingPlanSeat, rSeat: ReservedSeat) =>
            !seat.accessibility && selectedSeats.some((s) => s.equals(rSeat));
        const isTaken = (seat: SeatingPlanSeat, rSeat: ReservedSeat) =>
            !seat.isValidSeat ||
            !!seat.accessibility ||
            (reservedSeats.some((s) => s.equals(rSeat)) &&
                !allowedSeats.some((s) => s.equals(rSeat))) ||
            (!asAdmin && this.isAdminSeat(rSeat));

        for (const section of this.sections) {
            const isCircle = !!this.completeMasterplan?.zones.find(
                (z) => z.sectionId === section.id,
            )?.isFullCircle;
            for (const row of section.rows) {
                const seats = isCircle
                    ? openCircle(row.seats, (seat) => {
                          const rSeat = toReservedSeat(section, row, seat);
                          if (isSelected(seat, rSeat)) {
                              return 'selected';
                          }
                          return isTaken(seat, rSeat) ? 'taken' : 'empty';
                      })
                    : row.seats;
                let emptySeatStack: ReservedSeat[] = [];
                let selectedSeatStack: ReservedSeat[] = [];
                let leftSwapSeat: ReservedSeat | null = null;
                let allowRightSwap = false; // Only allow to move seats to the right if the left seat is adjacent to a empty seat, not a reserved seat or hallway

                for (const seat of [
                    ...seats,
                    SeatingPlanSeat.create({ label: '', type: SeatType.Space }),
                ]) {
                    const rSeat = toReservedSeat(section, row, seat);

                    if (isSelected(seat, rSeat)) {
                        if (emptySeatStack.length >= 1) {
                            allowRightSwap = true;
                        }
                        if (emptySeatStack.length === 1) {
                            // We have a 'should be reserved'
                            leftSwapSeat = emptySeatStack[0];
                        }
                        emptySeatStack = [];
                        selectedSeatStack.push(rSeat);
                    } else if (isTaken(seat, rSeat)) {
                        if (
                            allowRightSwap &&
                            emptySeatStack.length === 1 &&
                            selectedSeatStack.length
                        ) {
                            const from = selectedSeatStack[0];
                            const to = emptySeatStack[0];

                            // Move the first selected seat to the empty seat
                            adjustedSeats = adjustedSeats.map((s) => {
                                if (s.equals(from)) {
                                    return to;
                                }
                                return s;
                            });
                            didChange = true;
                        }

                        // Space or reserved
                        emptySeatStack = [];
                        selectedSeatStack = [];
                        leftSwapSeat = null; // When we reach a selected seat that is next to a reserved seat, we don't want to swap it any longer
                        allowRightSwap = false;
                    } else {
                        if (leftSwapSeat && selectedSeatStack.length) {
                            const from = selectedSeatStack[selectedSeatStack.length - 1];
                            const to = leftSwapSeat;

                            // Move the last selected seat to the empty seat
                            adjustedSeats = adjustedSeats.map((s) => {
                                if (s.equals(from)) {
                                    return to;
                                }
                                return s;
                            });
                            didChange = true;

                            leftSwapSeat = null;
                            emptySeatStack = [];
                            selectedSeatStack = [];
                        }

                        emptySeatStack.push(rSeat);
                    }
                }
            }
        }

        if (!didChange) {
            return null;
        }

        return adjustedSeats;
    }
}

/**
 * The seats of a row around a whole circle, from a place where the order does not matter: after a seat that is taken, or before at
 * least two empty seats. These come back at the end, because the last seat stands next to them. Without such a place no seat can
 * be moved to a better one.
 */
function openCircle(
    seats: SeatingPlanSeat[],
    getState: (seat: SeatingPlanSeat) => 'selected' | 'taken' | 'empty',
): SeatingPlanSeat[] {
    const states = seats.map(getState);
    const startAt = (index: number) => [...seats.slice(index), ...seats.slice(0, index)];
    const taken = states.indexOf('taken');
    if (taken !== -1) {
        return startAt(taken + 1);
    }
    const at = (index: number) => states[(index + states.length) % states.length];
    const start = states.findIndex(
        (state, i) => state === 'empty' && at(i - 1) === 'selected' && at(i + 1) === 'empty',
    );
    if (start === -1) {
        return [];
    }
    const opened = startAt(start);
    return [...opened, ...opened.slice(0, 2)];
}

function isNumeric(str: string) {
    return /^\d+$/.test(str);
}

function isAlphaNumeric(str: string) {
    return /^\D+$/.test(str);
}

function hasDigit(str: string) {
    return /\d+/.test(str);
}

function hasNonDigit(str: string) {
    return /\D+/.test(str);
}

export class ReservedSeat extends AutoEncoder {
    /**
     * Id of the section
     */
    @field({ decoder: StringDecoder, field: 'se' })
    section = '';

    /**
     * label of the row
     */
    @field({ decoder: StringDecoder, field: 'r' })
    row = '';

    /**
     * label of the seat
     */
    @field({ decoder: StringDecoder, field: 's' })
    seat = '';

    getName(
        webshop: Webshop | WebshopPreview,
        product: Product,
    ): { title: string; value: string }[] {
        if (!product.seatingPlanId) {
            return [];
        }
        const seatingPlan = webshop.meta.seatingPlans.find((p) => p.id === product.seatingPlanId);
        if (!seatingPlan) {
            return [];
        }

        const section = seatingPlan.sections.find((s) => s.id === this.section);
        const categoryName = seatingPlan.getCategoryName(this);
        const suffix = categoryName ? [{ title: $t('%M2'), value: categoryName }] : [];
        // Seats around a table can have no row
        const row = this.row ? [{ title: $t('%UT'), value: this.row }] : [];

        if (seatingPlan.sections.length === 1 || !section || section.name.length === 0) {
            // Don't mention the section
            return [
                ...row,
                {
                    title: $t('%nH'),
                    value: this.seat,
                },
                ...suffix,
            ];
        }

        return [
            {
                title: $t('%1V'),
                value: section.name.toString(),
            },
            ...row,
            {
                title: $t('%nH'),
                value: this.seat,
            },
            ...suffix,
        ];
    }

    getNameString(webshop: Webshop | WebshopPreview, product: Product) {
        if (!product.seatingPlanId) {
            return '';
        }
        const seatingPlan = webshop.meta.seatingPlans.find((p) => p.id === product.seatingPlanId);
        if (!seatingPlan) {
            return '';
        }

        const section = seatingPlan.sections.find((s) => s.id === this.section);

        if (seatingPlan.sections.length === 1 || !section) {
            if (this.row && isNumeric(this.row) !== isNumeric(this.seat)) {
                // Clean string
                return this.row + this.seat;
            }

            return this.getName(webshop, product)
                .map((p) => p.title + ': ' + p.value)
                .join(', ');
        }

        if (this.row && isNumeric(this.row) !== isNumeric(this.seat)) {
            // Clean string
            return section.name + ' ' + this.row + this.seat;
        }

        return this.getName(webshop, product)
            .map((p) => p.title + ': ' + p.value)
            .join(', ');
    }

    getShortName(product: Product) {
        if (!product.seatingPlanId) {
            return '';
        }

        if (!this.row) {
            return this.seat;
        }

        if (
            // both only digit
            isNumeric(this.row) &&
            isNumeric(this.seat)
        ) {
            return 'R' + this.row + 'Z' + this.seat;
        }

        if (
            // both only alphanumeric
            isAlphaNumeric(this.row) &&
            isAlphaNumeric(this.seat)
        ) {
            return this.row + '-' + this.seat;
        }

        if (
            (hasDigit(this.row) && hasNonDigit(this.row)) ||
            (hasDigit(this.seat) && hasNonDigit(this.seat))
        ) {
            if (this.row.includes('-') || this.seat.includes('-')) {
                return this.row + '/' + this.seat;
            }
            return this.row + '-' + this.seat;
        }

        // Clean string
        return this.row + this.seat;
    }

    equals(reservedSeat: ReservedSeat) {
        return (
            this.section === reservedSeat.section &&
            this.row === reservedSeat.row &&
            this.seat === reservedSeat.seat
        );
    }

    static sort(a: ReservedSeat, b: ReservedSeat) {
        if (a.section < b.section) {
            return -1;
        }
        if (a.section > b.section) {
            return 1;
        }
        if (a.row.padStart(10, '0') < b.row.padStart(10, '0')) {
            return -1;
        }
        if (a.row.padStart(10, '0') > b.row.padStart(10, '0')) {
            return 1;
        }
        if (a.seat.padStart(10, '0') < b.seat.padStart(10, '0')) {
            return -1;
        }
        if (a.seat.padStart(10, '0') > b.seat.padStart(10, '0')) {
            return 1;
        }
        return 0;
    }
}

export class CartReservedSeat extends ReservedSeat {
    /**
     * Additional price that was applied
     */
    @field({ decoder: IntegerDecoder, field: 'p', optional: true })
    @field({ ...upgradePriceFrom2To4DecimalPlaces, field: 'p', optional: true })
    price = 0;

    calculatePrice(seatingPlan: SeatingPlan) {
        const seat = seatingPlan.getSeat(this);
        if (!seat) {
            this.price = 0;
            return this.price;
        }
        const category = seatingPlan.categories.find((c) => c.id === seat.category);
        if (!category) {
            this.price = 0;
            return this.price;
        }
        this.price = category.price;
        return this.price;
    }
}
