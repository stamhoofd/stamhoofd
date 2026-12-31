<template>
    <div ref="root" class="edit-seating-plan-section-box" data-disable-enter-focus>
        <!-- A zone on the masterplan already looks at the stage, and the view around this box has its own history -->
        <div v-if="!zone" class="undo-buttons">
            <button v-tooltip="$t('%US')" type="button" class="button icon flip-vertical gray" @click="flip" />
            <button type="button" class="button icon undo gray" :disabled="!canUndo()" @click="undo" />
            <button type="button" class="button icon redo gray" :disabled="!canRedo()" @click="redo" />
        </div>
        <div class="seating-plan-section" :class="{ 'on-masterplan': !!zone }">
            <div class="padding-box" @pointerdown.left="startMarquee">
                <p v-if="!zone" class="button-row">
                    <button class="button text" type="button" @click="addRow($event, false)">
                        <span class="icon add" />
                        <span>{{ $t('%UT') }}</span>
                    </button>

                    <button class="button text" type="button" @click="addRow($event, true)">
                        <span class="icon add" />
                        <span>{{ $t('%UU') }}</span>
                    </button>
                </p>

                <div
                    class="seating-plan-seats" :class="{ curved: !!curve, 'upside-down': upsideDown, 'full-circle': isCircle, 'without-labels': isCircle && withoutRowLabels }" :style="{
                        '--sw': (curve ? curve.width : size.width) + 'px',
                        '--sh': height + 'px',
                        '--front': (curve ? curve.front : 0) + 'px',
                        '--zoom': zoom,
                        '--corners': corners,
                    }"
                >
                    <MasterplanZoneBackground v-if="zone && seatingPlan.masterplan" :seating-plan="seatingPlan" :masterplan="seatingPlan.masterplan" :zone="zone" :upside-down="upsideDown" />
                    <div
                        v-for="(row, index) of rows" :key="row.uuid" :ref="'row-' + row.uuid" class="seating-plan-row" :style="{
                            '--rw': row.width + 'px',
                            '--rh': row.height + 'px',
                            '--rx': row.x + 'px',
                            '--ry': row.y + 'px',
                            ...getRowEnds(row),
                            ...(zone && looksBack(clonedSeatingPlanSection, zone, index) ? { '--corners': cornersOfFacingRow } : {}),
                        }"
                    >
                        <input v-model="row.label" class="row-label left" :tabindex="zone ? -1 : undefined" :class="{error: isRowInvalid(row)}" @click.prevent="selectInput" @keydown.enter.prevent.stop="blurInput" @input="emitChange({ step: 'row ' + row.uuid })"><input v-model="row.label" class="row-label right" :tabindex="zone ? -1 : undefined" :class="{error: isRowInvalid(row)}" @click.prevent="selectInput" @keydown.enter.prevent.stop="blurInput" @input="emitChange({ step: 'row ' + row.uuid })"><button v-if="isRowSelected(row) || row.seats.length === 0" class="left add-seat-button button icon add gray hover-show" type="button" @click.prevent="addLeftSeat(row)" />

                        <button v-if="isRowSelected(row) || row.seats.length === 0" class="right add-seat-button button icon add gray hover-show" type="button" @click.prevent="addRightSeat(row)" />

                        <div>
                            <div
                                v-for="seat of row.seats" :key="seat.uuid" v-long-press="(e: MouseEvent | TouchEvent) => openContextMenu(e, seat)" class="seat" :class="{error: isSeatInvalid(seat), space: seat.isSpace, disabledPerson: isDisabledPersonSeat(seat), selected: isSeatSelected(seat)}" :style="{
                                    '--w': seat.width + 'px',
                                    '--h': seat.height + 'px',
                                    ...getSeatPlace(seat),
                                    '--color': getSeatColor(seat)
                                }" @click.left="selectSeat(seat, $event)" @pointerdown.left="preventIfNotSelected(seat, $event)" @contextmenu.prevent.stop="openContextMenu($event, seat)"
                            >
                                <input :ref="(el) => storeSeatEl(el as HTMLInputElement | null, seat.uuid)" :style="zone && seat.label.length > 2 ? { fontSize: 12 * getNumberScale(seat.label) + 'px' } : undefined" :data-uuid="seat.uuid" data-seat="true" :value="seat.label" :class="{error: isSeatInvalid(seat), space: seat.isSpace, disabledPerson: isDisabledPersonSeat(seat), selected: isSeatSelected(seat)}" @input="setSeat(row, seat, ($event as any).target.value)" @keydown.enter.prevent.stop="insertSeat(row, seat, $event)" @keydown.tab="selectNextSeat(seat, $event)"><span v-if="isDisabledPersonSeat(seat)" class="icon" :class="zone && seat.markings.length ? seatMarkingIcons[seat.markings[0]] : 'disabled-person'" />
                            </div>
                        </div>
                    </div>
                </div>

                <p v-if="!zone" class="button-row">
                    <button class="button text" type="button" @click="addRowBottom(false)">
                        <span class="icon add" />
                        <span>{{ $t('%UT') }}</span>
                    </button>

                    <button class="button text" type="button" @click="addRowBottom(true)">
                        <span class="icon add" />
                        <span>{{ $t('%UU') }}</span>
                    </button>
                </p>
            </div>
        </div>
        <!-- Always in view, also when the zone is larger than this box -->
        <div v-if="zone" class="zone-buttons">
            <STButton variant="text" size="small" icon="add" data-testid="add-row-button" @click="addRowAtBack(false)">
                {{ $t('%UT') }}
            </STButton>
            <STButton variant="text" size="small" icon="add" @click="addRowAtBack(true)">
                {{ $t('%UU') }}
            </STButton>
            <!-- Not next to the seat, because it would cover the seats of the next row -->
            <STButton variant="text" size="small" icon="more" :disabled="!selectedSeats.length" data-testid="seat-menu-button" @click.stop="openContextMenu($event, selectedSeats[selectedSeats.length - 1])">
                {{ selectedSeats.length > 1 ? $t('%ad0') : $t('%ah6') }}
            </STButton>
        </div>
        <!-- Inside a view, a fixed position starts at the corner of the view instead of the screen -->
        <Teleport to="body">
            <div v-if="marquee" class="seat-marquee" :style="marquee" data-testid="seat-selection-rectangle" />
        </Teleport>
        <p v-if="!zone && !isMobile" class="style-description-small">
            {{ $t('%UV') }} <template v-if="$isMac || $isIOS">
                {{ $t('%2P') }}
            </template><template v-else>
                {{ $t('%2B') }}
            </template> {{ $t('%UW') }}
        </p>
        <STErrorsDefault :error-box="errors.errorBox" />
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useFocused } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useIsIOS } from '@stamhoofd/components/hooks/useIsIOS.ts';
import { useIsMac } from '@stamhoofd/components/hooks/useIsMac.ts';
import { useIsMobile } from '@stamhoofd/components/hooks/useIsMobile.ts';
import { useValidation } from '@stamhoofd/components/errors/useValidation.ts';
import type { Validator } from '@stamhoofd/components/errors/Validator.ts';
import { getNumberScale, getPlace, getRowEnds as getEndsOfRows, getSeatCorners, getSeatGrid, getZoneExtent, isUpsideDown, looksBack } from '@stamhoofd/components/views/masterplan/geometry.ts';
import { getSeatMarkingName, seatMarkingIcons } from '@stamhoofd/components/views/masterplan/masterplanIcons.ts';
import MasterplanZoneBackground from '@stamhoofd/components/views/masterplan/MasterplanZoneBackground.vue';
import type { SeatingMasterplanZone } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { isFullCircle, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatingSizeConfiguration, SeatMarkings, SeatType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';

import { getFirstFreeSeat, getInvalidSeats, getSeatRows, hasNoRowLabels, moveNumbers } from './numbering.ts';

const props = defineProps<{
    seatingPlan: SeatingPlan;
    seatingPlanSection: SeatingPlanSection;
    validator: Validator | null;
    /** Size and place of the section on the masterplan */
    zone?: SeatingMasterplanZone | null;
}>();

const emits = defineEmits<{
    /** Changes with the same step are undone together, such as every digit of one number */
    (e: 'patch', patch: AutoEncoderPatchType<SeatingPlan>, step: string | null): void;
    /** Only for a zone. Call `choose` when the category is a part of the seating plan. */
    (e: 'addCategory', choose: (categoryId: string, step: string) => void): void;
}>();
const isMobile = useIsMobile();
const root = ref<HTMLElement | null>(null);
const isFocused = useFocused();

const seatElementsMap = new Map<string, HTMLInputElement>();

const errors = useErrors({ validator: props.validator });
useValidation(errors.validator, () => {
    return validate();
});

function storeSeatEl(el: HTMLInputElement | null, uuid: string) {
    if (el === null) {
        seatElementsMap.delete(uuid);
    } else {
        seatElementsMap.set(uuid, el);
    }
}

const clonedSeatingPlanSection = ref(props.seatingPlanSection.clone());
const selectedSeats = ref<SeatingPlanSeat[]>([]);

const historyStack: SeatingPlanSection[] = [];
let redoHistoryStack: SeatingPlanSection[] = [];
/** On macOS, a click with Control opens the context menu */
const multiSelectKey = useIsMac() || useIsIOS() ? 'Meta' : 'Control';
let multiSelectPressed = false;
let shiftPressed = false;
let hasFocus = false;

function getNextPattern(examples: string[]): string {
    if (examples.length === 0) {
        return '1';
    }
    if (examples.length === 1) {
        const v = examples[0];
        return incrementString(v);
    }

    if (examples.length === 2) {
        const v = examples[examples.length - 2];
        const v2 = examples[examples.length - 1];

        const difference = stringToNumber(v2) - stringToNumber(v);
        return incrementString(v2, difference);
    }

    // Detect pattern:
    // 17 19 20 -> 18
    // 17 19 18 -> 16
    const v = examples[examples.length - 3];
    const v2 = examples[examples.length - 2];
    const v3 = examples[examples.length - 1];
    const diff1 = stringToNumber(v2) - stringToNumber(v);
    const diff2 = stringToNumber(v3) - stringToNumber(v2);
    if (diff1 === diff2 * 2 || diff1 === -diff2 * 2) {
        // Return back
        return incrementString(v3, -diff1);
    }

    // Normal
    return incrementString(v3, diff2);
}

function stringToNumber(str: string) {
    // check is numeric
    if (parseInt(str) > 0) {
        return parseInt(str);
    }

    // check alphabetical
    // a = 1
    // b = 2
    // z = 26
    // aa = 27
    // ab = 28
    // az = 52
    // ba = 53
    const aCharCode = 'a'.charCodeAt(0);
    const zCharCode = 'z'.charCodeAt(0);

    // Convert into an array with min-max values aCharCode - zCharCode
    const chars = str.toLowerCase().split('').map(c => c.charCodeAt(0)).filter(c => c >= aCharCode && c <= zCharCode);

    // Calculate numeric value of this string
    let val = 0;
    for (let i = 0; i < chars.length; i++) {
        const char = chars[i] - aCharCode + 1;
        const index = chars.length - i;
        val += char * Math.pow(26, index - 1);
    }
    return val;
}

function numberToAlpha(num: number) {
    // 1 = a
    // 2 = b
    // 26 = z
    // 27 = aa
    // 28 = ab
    // 52 = az
    // 53 = ba
    const aCharCode = 'a'.charCodeAt(0);

    // Convert into an array with min-max values aCharCode - zCharCode
    const chars: number[] = [];

    // Calculate numeric value of this string
    let val = num;
    while (val > 0) {
        const char = (val - 1) % 26;
        chars.unshift(char + aCharCode);
        val = Math.floor((val - 1) / 26);
    }

    return chars.map(c => String.fromCharCode(c)).join('');
}

function incrementString(string: string, value = 1) {
    // check is numeric
    if (parseInt(string) > 0) {
        const val = parseInt(string) + value;
        if (val <= 0) {
            return '';
        }
        return (val).toString();
    }

    if (string.length === 0) {
        return '';
    }

    const isAllCaps = string.toUpperCase() === string;

    const val = stringToNumber(string) + value;
    return isAllCaps ? numberToAlpha(val).toUpperCase() : numberToAlpha(val);
}

onActivated(() => {
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onVisibilityChange);
});

onDeactivated(() => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('click', onDocumentClick);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', onVisibilityChange);
});

onMounted(() => {
    clonedSeatingPlanSection.value.updatePositions(sizeConfig.value);
    resizeObserver.observe(root.value!);
    window.addEventListener('keydown', onEscape, { capture: true });

    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onVisibilityChange);
});

onBeforeUnmount(() => {
    resizeObserver.disconnect();
    window.removeEventListener('keydown', onEscape, { capture: true });
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('click', onDocumentClick);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', onVisibilityChange);
});

function validate() {
    errors.errorBox = null;
    const se = new SimpleErrors();

    for (const [index, row] of rows.value.entries()) {
        if (isRowInvalid(row)) {
            se.addError(new SimpleError({
                code: 'invalid_row',
                message: 'Row without a unique label',
                human: $t('%afe', { row: (index + 1).toString() }),
            }));
        } else {
            for (const [seatIndex, seat] of row.seats.entries()) {
                if (isSeatInvalid(seat)) {
                    se.addError(new SimpleError({
                        code: 'invalid_seat',
                        message: 'Seat without a unique label',
                        human: $t('%aif', { row: (index + 1).toString(), seat: (seatIndex + 1).toString() }),
                    }));
                }
            }
        }
    }

    if (se.errors.length > 0) {
        errors.errorBox = new ErrorBox(se);
        return false;
    }

    return true;
}

const onDocumentClick = (event: MouseEvent) => {
    // If target went out of dom: ignore
    if (!document.body.contains(event.target as Node)) {
        return;
    }

    hasFocus = root.value?.contains(event.target as Node) ?? false;

    if (!hasFocus) {
        // Blur all
        selectedSeats.value = [];
        blurAll();
        return;
    }

    if (multiSelectPressed) {
        // Click inside: ignore
        return;
    }

    let insideSelection = false;

    // Check target is or is inside a button element
    if (event.target && (event.target as HTMLElement).closest('button')) {
        return;
    }

    for (const seat of selectedSeats.value) {
        const seatElement = seatElementsMap.get(seat.uuid);

        // Check event is inside the selected row
        if (seatElement && event.target && seatElement.contains(event.target as Node)) {
            insideSelection = true;
        }
    }

    if (!insideSelection) {
        selectedSeats.value = [];
        blurAll();
    }
};

const onVisibilityChange = () => {
    multiSelectPressed = false;
    shiftPressed = false;
};

const onKeyUp = (event: KeyboardEvent) => {
    // If lifting the key
    if (event.key === multiSelectKey) {
        multiSelectPressed = false;
    }
    if (event.key === 'Shift') {
        shiftPressed = false;
    }
};

const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === multiSelectKey) {
        multiSelectPressed = true;
    }
    if (event.key === 'Shift') {
        shiftPressed = true;
    }

    // The view around a zone has its own history
    if ((event.key === 'z' || event.key === 'Z') && hasFocus && !props.zone) {
        if ((event.metaKey || event.ctrlKey) && !event.shiftKey) {
            undo();
            event.preventDefault();
            return;
        }
        if ((event.metaKey || event.ctrlKey) && event.shiftKey) {
            redo();
            event.preventDefault();
            return;
        }
    }
};

const onKey = (event: KeyboardEvent) => {
    if (event.key === multiSelectKey) {
        multiSelectPressed = true;
    }
    if (event.key === 'Shift') {
        shiftPressed = true;
    }

    if (!hasFocus) {
        return;
    }

    if (event.key === 'a' && multiSelectPressed && hasFocus) {
        // Select all
        selectedSeats.value = rows.value.flatMap(r => r.seats);
        event.preventDefault();
        return;
    }

    if ((event.key === 'Backspace' || event.key === 'Delete') && selectedSeats.value.length) {
        // Delete the seats
        if (selectedSeats.value.length > 1) {
            const allowedEmptyRows = rows.value.filter(r => r.seats.length === 0);
            const seatRows = getSeatRows(clonedSeatingPlanSection.value);

            const changedRows = new Set<SeatingPlanRow>();
            for (const row of rows.value) {
                for (const seat of row.seats.filter(s => selectedSeats.value.includes(s))) {
                    removeSeat(row, seat);
                    changedRows.add(row);
                }
            }

            // Delete all rows that have been emptied completely
            const isEmptied = (row: SeatingPlanRow) => !row.seats.length || (!!props.zone && seatRows.includes(row) && changedRows.has(row) && row.seats.every(s => s.isSpace));
            clonedSeatingPlanSection.value.rows = rows.value.filter(r => !isEmptied(r) || allowedEmptyRows.includes(r));
            selectedSeats.value = [];
            emitChange();

            // Prevent default: don't delete input text
            event.preventDefault();
        } else {
            // First delete contents, and only then the seat
            const seat = selectedSeats.value[0];
            backspaceSeat(seat, event);
        }
        return;
    }

    // Arrow down
    // if (event.key === "Enter" && this.selectedRows.length) {
    //     const seat = this.getSelectedSeat()
    //     if (seat) {
    //         // Default behaviour
    //         return;
    //     }
    //     const lastSelectedRow = this.selectedRows[this.selectedRows.length - 1]
    //
    //     // Insert new seat in row
    //     this.selectedRows = [lastSelectedRow]
    //     this.insertSeat(lastSelectedRow, null, event)
    //     return;
    // }

    const arrow = getArrow(event.key);

    // Arrow down
    if (arrow === 'ArrowDown' && selectedSeats.value.length) {
        event.preventDefault(); // prevent scroll

        let newSeats: SeatingPlanSeat[] = [];
        for (const seat of selectedSeats.value) {
            // More complex
            const newSeat = getSeatAt(seat.x + seat.width / 2, seat.y + seat.height + seat.height / 2);
            if (newSeat) {
                newSeats.push(newSeat);
            } else {
                // Not possible
                return;
            }
        }

        // Unique array
        newSeats = newSeats.filter((s, index) => newSeats.indexOf(s) === index);

        if (newSeats.length === selectedSeats.value.length) {
            if (newSeats.length === 1) {
                selectSingleSeat(newSeats[0]);
            } else {
                selectedSeats.value = newSeats;
                blurAll();
            }
        }
    }

    // Arrow up
    if (arrow === 'ArrowUp' && selectedSeats.value.length) {
        event.preventDefault(); // prevent scroll

        let newSeats: SeatingPlanSeat[] = [];
        for (const seat of selectedSeats.value) {
            // More complex
            const newSeat = getSeatAt(seat.x + seat.width / 2, seat.y - seat.height / 2);
            if (newSeat) {
                newSeats.push(newSeat);
            } else {
                // Not possible
                newSeats.push(seat);
            }
        }

        // Unique array
        newSeats = newSeats.filter((s, index) => newSeats.indexOf(s) === index);

        if (newSeats.length === selectedSeats.value.length) {
            if (newSeats.length === 1) {
                selectSingleSeat(newSeats[0]);
            } else {
                selectedSeats.value = newSeats;
                blurAll();
            }
        }
    }

    // Arrow left
    if (arrow === 'ArrowLeft' && selectedSeats.value.length) {
        event.preventDefault(); // prevent scroll

        let newSeats: SeatingPlanSeat[] = [];
        for (const seat of selectedSeats.value) {
            // Get seat left index
            const row = rows.value.find(r => r.seats.includes(seat));
            if (!row) {
                continue;
            }
            const index = row.seats.indexOf(seat);
            if (index > 0) {
                newSeats.push(row.seats[index - 1]);
            } else {
                // Not possible
                newSeats.push(seat);
            }
        }

        // Unique array
        newSeats = newSeats.filter((s, index) => newSeats.indexOf(s) === index);

        if (newSeats.length === selectedSeats.value.length) {
            if (newSeats.length === 1) {
                selectSingleSeat(newSeats[0]);
            } else {
                selectedSeats.value = newSeats;
                blurAll();
            }
        }
    }

    // Arrow right
    if (arrow === 'ArrowRight' && selectedSeats.value.length) {
        event.preventDefault(); // prevent scroll

        let newSeats: SeatingPlanSeat[] = [];
        for (const seat of selectedSeats.value) {
            // Get seat left index
            const row = rows.value.find(r => r.seats.includes(seat));
            if (!row) {
                continue;
            }
            const index = row.seats.indexOf(seat);
            if (index >= 0 && index < row.seats.length - 1) {
                newSeats.push(row.seats[index + 1]);
            } else {
                // Not possible
                newSeats.push(seat);
            }
        }

        // Unique array
        newSeats = newSeats.filter((s, index) => newSeats.indexOf(s) === index);

        if (newSeats.length === selectedSeats.value.length) {
            if (newSeats.length === 1) {
                selectSingleSeat(newSeats[0]);
            } else {
                selectedSeats.value = newSeats;
                blurAll();
            }
        }
    }
};

// function getSelectedSeat() {
//     const active = document.activeElement;
//     if (active && active.getAttribute('data-uuid')) {
//         const uuid = active.getAttribute('data-uuid');

//         for (const row of rows.value) {
//             for (const seat of row.seats) {
//                 if (seat.uuid === uuid) {
//                     return { seat, row };
//                 }
//             }
//         }
//     }

//     return null;
// }

function getSeatColor(seat: SeatingPlanSeat) {
    return props.seatingPlan.getSeatColor(seat);
}

/** The arrow for the order of the rows and seats, which is the other way around when the first row is at the bottom */
function getArrow(key: string) {
    const opposite: Record<string, string> = { ArrowDown: 'ArrowUp', ArrowUp: 'ArrowDown', ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' };
    return upsideDown.value ? opposite[key] ?? key : key;
}

/** The rows and seats in the order you see them, from the top left to the bottom right */
function getVisualRows() {
    return upsideDown.value ? [...rows.value].reverse().map(r => [...r.seats].reverse()) : rows.value.map(r => r.seats);
}

/** In a zone tab goes to the next seat, never to the letter of a row: numbers typed there would replace the letters */
function selectNextSeat(seat: SeatingPlanSeat, event: KeyboardEvent) {
    if (!props.zone) {
        return;
    }
    const seats = getVisualRows().flat().filter(s => !s.isSpace);
    const next = seats[seats.indexOf(seat) + (event.shiftKey ? -1 : 1)];
    if (next) {
        event.preventDefault();
        selectSingleSeat(next);
    }
}

function getSeatAt(x: number, y: number) {
    for (const row of rows.value) {
        if (row.y <= y && row.y + row.height >= y) {
            // It should be this row, no other
            for (const seat of row.seats) {
                if (seat.x + seat.width >= x) {
                    return seat;
                }
            }

            // Return last seat
            return row.seats[row.seats.length - 1] ?? null;
        }
    }
    return null;
}

function emitChange(options: { adjustHistory?: boolean; step?: string } = {}) {
    // We use seatingPlanSection for the history stack because this one won't be changed already
    if (options.adjustHistory !== false && !props.zone) {
        historyStack.push(props.seatingPlanSection.clone());

        // clear redo stack
        redoHistoryStack = [];
    }

    clonedSeatingPlanSection.value.updatePositions(sizeConfig.value);

    const seatingPlanPatch = SeatingPlan.patch({ id: props.seatingPlan.id });
    seatingPlanPatch.sections.addPatch(SeatingPlanSection.patch({
        id: props.seatingPlanSection.id,
        rows: clonedSeatingPlanSection.value.rows.map(r => r.clone()) as any,
    }));
    emits('patch', seatingPlanPatch, options.step ?? null);
}

function canUndo() {
    return historyStack.length > 0;
}

function flip() {
    clonedSeatingPlanSection.value.rows.reverse();
    emitChange();
}

function undo() {
    if (!canUndo()) {
        return;
    }
    const last = historyStack.pop();
    if (last) {
        redoHistoryStack.push(clonedSeatingPlanSection.value.clone());
        clonedSeatingPlanSection.value = last;
        emitChange({ adjustHistory: false });
    }
}

function canRedo() {
    return redoHistoryStack.length > 0;
}

function redo() {
    if (!canRedo()) {
        return;
    }
    const last = redoHistoryStack.pop();
    if (last) {
        historyStack.push(clonedSeatingPlanSection.value.clone());
        clonedSeatingPlanSection.value = last;
        emitChange({ adjustHistory: false });
    }
}

const sizeConfig = computed(() => {
    let config = new SeatingSizeConfiguration({
        seatWidth: 28,
        seatHeight: 28,
        seatXSpacing: 3,
        seatYSpacing: 10,
    });
    if (props.zone) {
        const { column, row, width, depth } = getSeatGrid(clonedSeatingPlanSection.value, props.zone);
        config = new SeatingSizeConfiguration({ seatWidth: width, seatHeight: depth, seatXSpacing: column - width, seatYSpacing: row - depth });
    } else if (isMobile) {
        config = new SeatingSizeConfiguration({
            seatWidth: 35,
            seatHeight: 35,
            seatXSpacing: 3 / 4 * 5,
            seatYSpacing: 10 / 4 * 5,
        });
    }

    if (!props.zone) {
        clonedSeatingPlanSection.value.correctSizeConfig(config);
    }
    return config;
});

watch(sizeConfig, config => clonedSeatingPlanSection.value.updatePositions(config));

const size = computed(() => clonedSeatingPlanSection.value.calculateSize(sizeConfig.value));

const rows = computed(() => clonedSeatingPlanSection.value.rows);

/** The zone looks down on the plan, so its first row is at the bottom here too */
const upsideDown = computed(() => !!props.zone && isUpsideDown(props.zone));
const height = computed(() => Math.max(size.value.height, props.zone?.height ?? 0));

/** Room for curved or slanted rows. The ends of a curved row are in front of the first row. */
const curve = computed(() => {
    const { zone } = props;
    if (!zone || (zone.radius === null && !zone.skew && !upsideDown.value)) {
        return null;
    }
    const { left, right, top } = getZoneExtent(zone);
    return { zone, width: Math.max(isCircle.value ? 0 : size.value.width, 2 * Math.max(-left, right)), front: Math.max(0, -top) };
});

/** Seats on the masterplan are round at the back, the side away from the stage */
const corners = computed(() => !props.zone ? undefined : getCorners(upsideDown.value));
/** At a table this row looks at the row behind it */
const cornersOfFacingRow = computed(() => getCorners(!upsideDown.value));

function getCorners(isTurned: boolean) {
    const [front, , back] = getSeatCorners(sizeConfig.value.seatWidth, sizeConfig.value.seatHeight);
    return (isTurned ? [back, back, front, front] : [front, front, back, back]).map(c => c + 'px').join(' ');
}

const isCircle = computed(() => !!props.zone && isFullCircle(props.zone));

/** On both sides of a zone, for the letters of its rows */
const labelRoom = 70;
const availableWidth = ref(0);
const resizeObserver = new ResizeObserver(() => availableWidth.value = root.value?.clientWidth ?? 0);
/** A wide zone becomes smaller, so it fits together with its row letters */
const zoom = computed(() => props.zone && availableWidth.value ? Math.max(0.45, Math.min(1, (availableWidth.value - 2 * labelRoom) / (curve.value?.width ?? size.value.width))) : 1);

/** From a place in the straight rows to its place on the curve */
function getCurvedPlace(x: number, y: number) {
    const { zone, width } = curve.value!;
    const half = sizeConfig.value.seatHeight / 2;
    const p = getPlace({ x: x - size.value.width / 2, y: y + half }, zone);
    if (upsideDown.value) {
        return { x: width / 2 - p.x, y: height.value - half - p.y, angle: p.angle };
    }
    return { x: p.x + width / 2, y: p.y - half, angle: p.angle };
}

function getSeatPlace(seat: SeatingPlanSeat) {
    if (!curve.value) {
        return { '--x': seat.x + 'px', '--y': seat.y + 'px' };
    }
    const { x, y, angle } = getCurvedPlace(seat.x + seat.width / 2, seat.y);
    return { '--x': x - seat.width / 2 + 'px', '--y': y + 'px', '--angle': angle + 'rad' };
}

const rowEnds = computed(() => props.zone ? getEndsOfRows(clonedSeatingPlanSection.value, props.zone) : null);

/** The buttons follow the ends of a curved row, and the letters stand on one line next to them */
function getRowEnds(row: SeatingPlanRow) {
    if (!curve.value) {
        return {};
    }
    const middle = size.value.width / 2;
    if (isCircle.value) {
        // There is no room next to the last seat, only in the middle of the circle
        const radius = props.zone!.radius!;
        const y = (upsideDown.value ? height.value + radius : -radius) - row.height / 2;
        const at = (name: string, x: number) => ({ [`--${name}x`]: curve.value!.width / 2 + x + 'px', [`--${name}y`]: y + 'px' });
        const top = getCurvedPlace(middle + Math.PI * (radius + row.y + row.height / 2), row.y);
        return { '--label-left-x': top.x + 'px', '--label-left-y': top.y + 'px', ...at('add-left-', -14), ...at('add-right-', 14) };
    }
    const ends = rowEnds.value?.get(row);
    const at = (name: string, x: number) => {
        const p = getCurvedPlace(x, row.y);
        return { [`--${name}x`]: p.x + 'px', [`--${name}y`]: p.y + 'px' };
    };
    return { ...at('label-left-', ends ? middle + ends.left.x - 46 : row.x - 46), ...at('label-right-', ends ? middle + ends.right.x + 46 : row.x + row.width + 46), ...at('add-left-', row.x - 18), ...at('add-right-', row.x + row.width + 18) };
}

const withoutRowLabels = computed(() => hasNoRowLabels(rows.value));

/** Without row labels a copied row can not have the same numbers */
function copySeats(row: SeatingPlanRow | undefined) {
    const copy = SeatingPlanRow.create({ seats: (row?.seats ?? []).map(s => s.clone()) });
    if (withoutRowLabels.value) {
        moveNumbers([copy], getFirstFreeSeat([...otherSections.value, clonedSeatingPlanSection.value]));
    }
    return copy.seats;
}

/** Follows the seats before it, unless another row or zone already has that number and there are no row labels */
function getNextNumber(previousIds: string[]) {
    const label = getNextPattern(previousIds);
    const slug = Formatter.slug(label);
    if (takenNumbers.value && (takenNumbers.value.has(slug) || rows.value.some(r => r.seats.some(s => !s.isSpace && Formatter.slug(s.label) === slug)))) {
        return getFirstFreeSeat([...otherSections.value, clonedSeatingPlanSection.value]).toString();
    }
    return label;
}

function getLastRows() {
    return withoutRowLabels.value ? getSeatRows(clonedSeatingPlanSection.value) : clonedSeatingPlanSection.value.rows.filter(r => !!r.label);
}

function addRow(_event: Event, isSpace: boolean) {
    const lastRows = getLastRows().reverse();
    const lastIds = lastRows.map(r => r.label);
    const label = isSpace || withoutRowLabels.value ? '' : getNextPattern(lastIds);

    const row = SeatingPlanRow.create({
        label,
        seats: isSpace ? [SeatingPlanSeat.create({ type: SeatType.Space, grow: 1 }), SeatingPlanSeat.create({ type: SeatType.Space, grow: 1 }), SeatingPlanSeat.create({ type: SeatType.Space, grow: 1 })] : copySeats(lastRows[lastRows.length - 1]),
    });
    clonedSeatingPlanSection.value.rows.unshift(row);
    emitChange();
}

function addRowBottom(isSpace: boolean) {
    const lastRows = getLastRows();
    const lastIds = lastRows.map(r => r.label);
    const next = getNextPattern(lastIds);
    // C, B, A has nothing after it: then the first letter that is not used yet
    const highest = [...lastIds].sort((a, b) => stringToNumber(b) - stringToNumber(a))[0];
    const label = isSpace || withoutRowLabels.value ? '' : (next && !lastIds.includes(next) ? next : incrementString(highest ?? ''));

    const row = SeatingPlanRow.create({
        label,
        seats: isSpace ? [SeatingPlanSeat.create({ type: SeatType.Space, grow: 1 }), SeatingPlanSeat.create({ type: SeatType.Space, grow: 1 }), SeatingPlanSeat.create({ type: SeatType.Space, grow: 1 })] : copySeats(lastRows[lastRows.length - 1]),
    });
    clonedSeatingPlanSection.value.rows.push(row);
    emitChange();
}

/** The first row stands at the stage, so new rows of a zone come behind the last one */
function addRowAtBack(isSpace: boolean) {
    addRowBottom(isSpace);
    nextTick(() => {
        const labels = root.value?.querySelectorAll('.row-label.left');
        labels?.[labels.length - 1]?.scrollIntoView({ block: 'center' });
    }).catch(console.error);
}

function setWidth(blockWidth: number, grow = 0) {
    for (const seat of new Set(selectedSeats.value)) {
        const row = rows.value.find(r => r.seats.includes(seat));
        const last = row?.seats.at(-1);
        if (props.zone && last?.isSpace && last !== seat) {
            // The empty place at the end of the row becomes smaller or larger, so the other seats stay where they are
            last.blockWidth = Math.max(0.1, last.blockWidth + seat.blockWidth - blockWidth);
        }
        seat.blockWidth = blockWidth;
        seat.grow = grow;
    }
    emitChange();
    return true;
}

/** A new seat at the end of a row takes the empty place there, so the other seats do not move */
function takeSpace(row: SeatingPlanRow, index: number) {
    const space = row.seats[index];
    if (!props.zone || !space?.isSpace || space.blockWidth < 2) {
        return;
    }
    space.blockWidth -= 2;
    if (!space.blockWidth) {
        row.seats.splice(index, 1);
    }
}

/** A row for a horizontal aisle, or without anything yet */
function isAisle(row: SeatingPlanRow) {
    return !row.label && row.seats.every(s => s.isSpace);
}

function addRightSeat(row: SeatingPlanRow) {
    const lastIds = row.seats.map(s => s.label);
    const label = isAisle(row) ? '' : getNextNumber(lastIds);

    const seat = SeatingPlanSeat.create({
        label,
        category: props.seatingPlan.categories[0]?.id ?? null,
        type: isAisle(row) ? SeatType.Space : SeatType.Seat,
        grow: isAisle(row) ? 1 : 0,
    });
    takeSpace(row, row.seats.length - 1);
    row.seats.push(seat);
    emitChange();

    nextTick(() => {
        nextTick(() => {
            selectSingleSeat(seat);
        }).catch(reportCaughtException('browser.dashboard.edit_seating_plan_section_box'));
    }).catch(reportCaughtException('browser.dashboard.edit_seating_plan_section_box'));
}

function addLeftSeat(row: SeatingPlanRow) {
    const lastIds = row.seats.map(s => s.label).reverse();
    const label = isAisle(row) ? '' : getNextNumber(lastIds);

    const seat = SeatingPlanSeat.create({
        label,
        category: props.seatingPlan.categories[0]?.id ?? null,
        type: isAisle(row) ? SeatType.Space : SeatType.Seat,
        grow: isAisle(row) ? 1 : 0,
    });
    takeSpace(row, 0);
    row.seats.unshift(seat);
    emitChange();

    nextTick(() => {
        nextTick(() => {
            selectSingleSeat(seat);
        }).catch(reportCaughtException('browser.dashboard.edit_seating_plan_section_box'));
    }).catch(reportCaughtException('browser.dashboard.edit_seating_plan_section_box'));
}

// -- Selecting seats with a rectangle

/** On the screen, while dragging */
const marquee = ref<Record<'left' | 'top' | 'width' | 'height', string> | null>(null);

function startMarquee(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (event.pointerType !== 'mouse' || target === document.activeElement || target.closest('button')) {
        return;
    }
    const { clientX: x, clientY: y } = event;
    const controller = new AbortController();
    const { signal } = controller;

    window.addEventListener('pointermove', (move) => {
        if (!marquee.value && Math.hypot(move.clientX - x, move.clientY - y) < 6) {
            return;
        }
        // Otherwise the browser selects the text of the seats
        blurAll();
        window.getSelection()?.removeAllRanges();
        const rect = { left: Math.min(x, move.clientX), top: Math.min(y, move.clientY), right: Math.max(x, move.clientX), bottom: Math.max(y, move.clientY) };
        marquee.value = { left: rect.left + 'px', top: rect.top + 'px', width: rect.right - rect.left + 'px', height: rect.bottom - rect.top + 'px' };
        selectedSeats.value = rows.value.flatMap(r => r.seats).filter((seat) => {
            const bounds = seat.isSpace ? null : seatElementsMap.get(seat.uuid)?.getBoundingClientRect();
            return bounds && bounds.left < rect.right && bounds.right > rect.left && bounds.top < rect.bottom && bounds.bottom > rect.top;
        });
    }, { signal });

    const stop = () => {
        controller.abort();
        if (marquee.value) {
            marquee.value = null;
            hasFocus = true;
            // The click after dragging would select one seat, or nothing
            const ignore = (click: Event) => click.stopPropagation();
            window.addEventListener('click', ignore, { capture: true, once: true });
            setTimeout(() => window.removeEventListener('click', ignore, { capture: true }), 0);
        }
    };
    window.addEventListener('pointerup', stop, { signal });
    window.addEventListener('pointercancel', stop, { signal });
}

/** The first escape only clears the selection, the next one closes the view */
function onEscape(event: KeyboardEvent) {
    if (event.key === 'Escape' && selectedSeats.value.length && isFocused.value && !document.querySelector('.context-menu, .centered-message')) {
        event.stopImmediatePropagation();
        selectedSeats.value = [];
        blurAll();
    }
}

function isRowSelected(row: SeatingPlanRow) {
    return !!row.seats.find(s => selectedSeats.value.includes(s));
}

function isSeatSelected(seat: SeatingPlanSeat) {
    return selectedSeats.value.includes(seat);
}

function preventIfNotSelected(seat: SeatingPlanSeat, event: Event) {
    if (!selectedSeats.value.includes(seat)) {
        event.preventDefault();
    }
}

function selectSeat(seat: SeatingPlanSeat, event: Event) {
    let seats = [seat];
    if (shiftPressed) {
        if (selectedSeats.value.length === 0) {
            // Select first behaviour
        } else {
            const lastSelectedSeat = selectedSeats.value[selectedSeats.value.length - 1];
            const lastSelectedRowIndex = rows.value.findIndex(r => r.seats.includes(lastSelectedSeat));
            const currentRowIndex = rows.value.findIndex(r => r.seats.includes(seat));

            if (lastSelectedRowIndex === -1 || currentRowIndex === -1) {
                // Not possible
                return;
            }

            const lastSelectedRow = rows.value[lastSelectedRowIndex];
            const currentRow = rows.value[currentRowIndex];

            const lastIndex = lastSelectedRow.seats.indexOf(lastSelectedSeat);
            const currentIndex = currentRow.seats.indexOf(seat);

            const firstSeat = lastSelectedRowIndex === currentRowIndex ? (lastIndex < currentIndex ? lastSelectedSeat : seat) : (lastSelectedRowIndex < currentRowIndex ? lastSelectedSeat : seat);
            const lastSeat = firstSeat === lastSelectedSeat ? seat : lastSelectedSeat;

            const firstSeatRowIndex = rows.value.findIndex(r => r.seats.includes(firstSeat));
            const lastSeatRowIndex = rows.value.findIndex(r => r.seats.includes(lastSeat));

            const firstSeatRow = rows.value[firstSeatRowIndex];
            const lastSeatRow = rows.value[lastSeatRowIndex];

            const firstSeatIndex = firstSeatRow.seats.indexOf(firstSeat);
            const lastSeatIndex = lastSeatRow.seats.indexOf(lastSeat);

            // Start at the first seat (seat by seat and row by row), and loop all seats until the last seat
            let seatIndex = firstSeatIndex;
            let rowIndex = firstSeatRowIndex;
            seats = [];

            while (rowIndex < lastSeatRowIndex || (rowIndex === lastSeatRowIndex && seatIndex <= lastSeatIndex)) {
                const row = rows.value[rowIndex];
                if (row.seats.length) {
                    seats.push(row.seats[seatIndex]);
                }

                if (seatIndex >= row.seats.length - 1) {
                    rowIndex++;
                    seatIndex = 0;
                } else {
                    seatIndex++;
                }
            }

            // Make sure we keep pervious lastSelectedSeat at the end of the array (consistent behaviour when choosing a different seat)
            seats = seats.filter(s => s !== lastSelectedSeat);
            if (!multiSelectPressed) {
                seats.push(lastSelectedSeat);
            }
        }
    }

    if (multiSelectPressed) {
        // Only select it without focus
        for (const oneSeat of seats) {
            if (selectedSeats.value.includes(oneSeat)) {
                // Only remove on click event (not focus)
                selectedSeats.value = selectedSeats.value.filter(s => s !== oneSeat);
            } else {
                selectedSeats.value.push(oneSeat);
            }
        }

        // Update focus of seat that was clicked on
        if (selectedSeats.value.includes(seat)) {
            selectInput(event);

            // Make sure we keep 'seat' at the end of the selectedSeats.value (for next shift action)
            selectedSeats.value = selectedSeats.value.filter(s => s !== seat);
            selectedSeats.value.push(seat);
        } else {
            blurInput(event);
        }

        return;
    }

    selectedSeats.value = seats;
    selectInput(event);
}

function selectInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    // Check input is INPUT otherwise select child
    if (input.tagName !== 'INPUT') {
        const childInput = input.querySelector('input');
        if (childInput) {
            // Only select if not yet focused
            if (document.activeElement !== childInput) {
                childInput.select();
            }
        }
        return;
    }
    if (document.activeElement !== input) {
        input.select();
    }
}

function blurInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    // Check input is INPUT otherwise select child
    if (input.tagName !== 'INPUT') {
        const childInput = input.querySelector('input');
        if (childInput) {
            childInput.blur();
        }
        return;
    }
    input.blur();
}

function isRowInvalid(row: SeatingPlanRow) {
    if (!row.label) {
        // Seats need a row, unless no row of this zone has a label
        return !withoutRowLabels.value && !!row.seats.find(s => !s.isSpace);
    }

    // Should not have a row with the same label
    const slug = Formatter.slug(row.label);
    return clonedSeatingPlanSection.value.rows.filter(r => Formatter.slug(r.label) === slug).length > 1; // Row is also included, so should be 1
}

/** Every seat looks this up on every render: too slow in a large zone when it searches its whole row */
const invalidSeats = computed(() => getInvalidSeats(rows.value, takenNumbers.value));
const otherSections = computed(() => props.seatingPlan.sections.filter(s => s.id !== props.seatingPlanSection.id));
const takenNumbers = computed(() => withoutRowLabels.value ? new Set(otherSections.value.filter(s => hasNoRowLabels(s.rows)).flatMap(s => s.rows).flatMap(r => r.seats).filter(s => !s.isSpace).map(s => Formatter.slug(s.label))) : undefined);

function isSeatInvalid(seat: SeatingPlanSeat) {
    return invalidSeats.value.has(seat.uuid);
}

function setSeat(_row: SeatingPlanRow, seat: SeatingPlanSeat, value: string) {
    seat.label = value;
    emitChange({ step: 'seat ' + seat.uuid });

    // Select all other seats and rows
    // this.selectedRows = [row]
    selectedSeats.value = [seat];
}

function insertSeat(row: SeatingPlanRow, seat: SeatingPlanSeat | null, event: KeyboardEvent) {
    // Insert a seat in the row
    const index = seat === null ? (row.seats.length - 1) : row.seats.indexOf(seat);
    if (seat === null || index >= 0) {
        // To the right of this seat on the screen
        const previousIds = upsideDown.value ? row.seats.slice(index).map(s => s.label).reverse() : row.seats.slice(0, index + 1).map(s => s.label);
        const label = getNextNumber(previousIds);

        const newSeat = SeatingPlanSeat.create({
            label,
            category: seat?.category ?? props.seatingPlan.categories[0]?.id ?? null,
        });
        row.seats.splice(upsideDown.value ? index : index + 1, 0, newSeat);
        emitChange();

        nextTick(() => {
            nextTick(() => {
                selectSingleSeat(newSeat);
            }).catch(reportCaughtException('browser.dashboard.edit_seating_plan_section_box'));
        }).catch(reportCaughtException('browser.dashboard.edit_seating_plan_section_box'));
    }

    // We handled the event, don't change the input
    event.preventDefault();
}

function selectSingleSeat(seat: SeatingPlanSeat) {
    const ref = seatElementsMap.get(seat.uuid);
    if (ref) {
        selectedSeats.value = [seat];
        ref.select();
    } else {
        console.warn('Could not find input ' + seat.uuid);
    }
}

function backspaceRow(row: SeatingPlanRow, event: Event) {
    // Delete the row
    const index = clonedSeatingPlanSection.value.rows.indexOf(row);
    if (index >= 0) {
        clonedSeatingPlanSection.value.rows.splice(index, 1);
        emitChange();
    }

    // We handled the event, don't change the input
    event.preventDefault();
}

/** On the masterplan a chair that is gone leaves its place empty, so the other chairs stay where they are. An empty place itself is closed. */
function removeSeat(row: SeatingPlanRow, seat: SeatingPlanSeat) {
    if (props.zone && !seat.isSpace) {
        seat.type = SeatType.Space;
        seat.label = '';
        seat.markings = [];
        return;
    }
    row.seats.splice(row.seats.indexOf(seat), 1);
}

function backspaceSeat(seat: SeatingPlanSeat, event: KeyboardEvent) {
    if (seat.label.length > 0) {
        return;
    }
    const row = clonedSeatingPlanSection.value.rows.find(r => r.seats.includes(seat));
    if (!row) {
        return;
    }

    // Delete the seat from the row
    const index = row.seats.indexOf(seat);
    if (index >= 0) {
        removeSeat(row, seat);
        emitChange();

        // Focus the previous seat, or next seat (if it was first)
        const newSeat = row.seats[index - 1] ?? row.seats[index];
        if (newSeat) {
            selectSingleSeat(newSeat);
        }
    }

    // If total seats left is 0, delete the row
    if (row.seats.length === 0 || (props.zone && row.seats.every(s => s.isSpace))) {
        backspaceRow(row, event);
    }

    // We handled the event, don't change the input
    event.preventDefault();
}

function isDisabledPersonSeat(seat: SeatingPlanSeat) {
    return seat.markings.length > 0;
}

/** Null for a normal seat */
function setMarking(marking: SeatMarkings | null) {
    for (const seat of selectedSeats.value) {
        seat.markings = marking ? [marking] : [];
    }
    emitChange();
    return true;
}

function blurAll() {
    const el = document.activeElement as HTMLElement;
    if (el && root.value?.contains(el) && el.hasAttribute('data-seat')) {
        el.blur();
    }
}

/** Gives the seats to the right of this one the numbers that follow, with the same steps as they have now */
function continueNumbers(row: SeatingPlanRow, seat: SeatingPlanSeat) {
    const seats = (upsideDown.value ? [...row.seats].reverse() : row.seats).filter(s => !s.isSpace);
    const following = seats.slice(seats.indexOf(seat) + 1);
    const step = following.length > 1 ? stringToNumber(following[1].label) - stringToNumber(following[0].label) : 0;
    for (const [index, next] of following.entries()) {
        next.label = incrementString(seat.label, (step || 1) * (index + 1));
    }
    emitChange();
}

function getInsertMenu(row: SeatingPlanRow, seatIndex: number) {
    return new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%nH'),
                icon: 'seat',
                action: () => {
                    if (seatIndex >= 0) {
                        let previousIds = row.seats.slice(0, seatIndex).map(s => s.label);
                        if (previousIds.length === 0) {
                            // next ids, reversed
                            previousIds = row.seats.slice(seatIndex).map(s => s.label).reverse();
                        }
                        const label = getNextNumber(previousIds);
                        row.seats.splice(seatIndex, 0, SeatingPlanSeat.create({
                            label,
                            category: props.seatingPlan.categories[0]?.id ?? null,
                        }));
                        emitChange();
                    }
                    return true;
                },
            }),
            new ContextMenuItem({
                name: $t('%UU'),
                childMenu: new ContextMenu([
                    [
                        new ContextMenuItem({
                            name: '1',
                            action: () => {
                                if (seatIndex >= 0) {
                                    row.seats.splice(seatIndex, 0, SeatingPlanSeat.create({
                                        type: SeatType.Space,
                                        category: props.seatingPlan.categories[0]?.id ?? null,
                                    }));
                                    emitChange();
                                }
                                return true;
                            },
                        }),
                        new ContextMenuItem({
                            name: '2',
                            action: () => {
                                if (seatIndex >= 0) {
                                    row.seats.splice(seatIndex, 0, SeatingPlanSeat.create({
                                        blockWidth: 4,
                                        type: SeatType.Space,
                                        category: props.seatingPlan.categories[0]?.id ?? null,
                                    }));
                                    emitChange();
                                }
                                return true;
                            },
                        }),
                        new ContextMenuItem({
                            name: '3',
                            action: () => {
                                if (seatIndex >= 0) {
                                    row.seats.splice(seatIndex, 0, SeatingPlanSeat.create({
                                        blockWidth: 6,
                                        type: SeatType.Space,
                                        category: props.seatingPlan.categories[0]?.id ?? null,
                                    }));
                                    emitChange();
                                }
                                return true;
                            },
                        }),
                        new ContextMenuItem({
                            name: '4',
                            action: () => {
                                if (seatIndex >= 0) {
                                    row.seats.splice(seatIndex, 0, SeatingPlanSeat.create({
                                        blockWidth: 8,
                                        type: SeatType.Space,
                                        category: props.seatingPlan.categories[0]?.id ?? null,
                                    }));
                                    emitChange();
                                }
                                return true;
                            },
                        }),
                        new ContextMenuItem({
                            name: $t('%RW'),
                            description: $t('%a9c'),
                            action: () => {
                                if (seatIndex >= 0) {
                                    row.seats.splice(seatIndex, 0, SeatingPlanSeat.create({
                                        grow: 1,
                                        type: SeatType.Space,
                                        category: props.seatingPlan.categories[0]?.id ?? null,
                                    }));
                                    emitChange();
                                }
                                return true;
                            },
                        }),
                    ],
                ]),
            }),
        ],
    ]);
}

function addCategory() {
    const seats = [...selectedSeats.value];
    emits('addCategory', (categoryId, step) => {
        for (const seat of seats) {
            seat.category = categoryId;
        }
        emitChange({ step });
    });
}

function openContextMenu(event: MouseEvent | TouchEvent, seat: SeatingPlanSeat) {
    if (isMobile) {
        blurAll();
    }

    // If seat is outside selection: select only this seat
    if (!selectedSeats.value.includes(seat)) {
        selectSeat(seat, event);
    }

    const selectedRows = clonedSeatingPlanSection.value.rows.filter(r => isRowSelected(r));
    const items: ContextMenuItem[][] = [];

    if (selectedRows.length === 1) {
        const row = selectedRows[0];

        // Single row menu
        items.push([
            new ContextMenuItem({
                name: $t('%UT'),
                childMenu: new ContextMenu([
                    [
                        new ContextMenuItem({
                            name: $t('%KK'),
                            icon: 'copy',
                            action: () => {
                                const clonedRow = row.clone();

                                const previousIds = clonedSeatingPlanSection.value.rows.slice(clonedSeatingPlanSection.value.rows.indexOf(row)).map(r => r.label).reverse();
                                clonedRow.label = withoutRowLabels.value ? '' : getNextPattern(previousIds);
                                clonedRow.seats = copySeats(row);
                                const index = clonedSeatingPlanSection.value.rows.indexOf(row);
                                if (index >= 0) {
                                    clonedSeatingPlanSection.value.rows.splice(index, 0, clonedRow);
                                    emitChange();
                                }
                                return true;
                            },
                        }),

                        ...[
                            { name: $t('%10o'), icon: 'arrow-up', direction: upsideDown.value ? 1 : -1 },
                            { name: $t('%10p'), icon: 'arrow-down', direction: upsideDown.value ? -1 : 1 },
                        ].map(({ name, icon, direction }) => new ContextMenuItem({
                            name,
                            icon,
                            disabled: !rows.value[rows.value.indexOf(row) + direction],
                            action: () => {
                                const index = rows.value.indexOf(row);
                                clonedSeatingPlanSection.value.rows.splice(index, 1);
                                clonedSeatingPlanSection.value.rows.splice(index + direction, 0, row);
                                emitChange();
                                return true;
                            },
                        })),
                        new ContextMenuItem({
                            name: $t('%CJ'),
                            destructive: true,
                            icon: 'trash',
                            action: () => {
                                const index = clonedSeatingPlanSection.value.rows.indexOf(row);
                                if (index >= 0) {
                                    clonedSeatingPlanSection.value.rows.splice(index, 1);
                                    emitChange();
                                }
                                return true;
                            },
                        }),
                    ],
                ]),
            }),
        ]);
    }

    // Single seat items
    if (selectedSeats.value.length === 1) {
        const seat = selectedSeats.value[0];
        const row = clonedSeatingPlanSection.value.rows.find(r => r.seats.includes(seat));
        if (!row) {
            return;
        }
        // The sides on the screen
        const sides = [
            { name: $t('%a7e'), icon: 'arrow-left', direction: upsideDown.value ? 1 : -1 },
            { name: $t('%a0Z'), icon: 'arrow-right', direction: upsideDown.value ? -1 : 1 },
        ];
        if (!seat.isSpace && seat.label) {
            items.push([
                new ContextMenuItem({
                    name: $t('%aba', { seat: seat.label }),
                    icon: 'ol',
                    action: () => continueNumbers(row, seat),
                }),
            ]);
        }
        items.push([
            new ContextMenuItem({
                name: $t('%a1z'),
                childMenu: new ContextMenu([
                    sides.map(({ name, icon, direction }) => new ContextMenuItem({
                        name,
                        icon,
                        disabled: !row.seats[row.seats.indexOf(seat) + direction],
                        action: () => {
                            const index = row.seats.indexOf(seat);
                            row.seats.splice(index, 1);
                            row.seats.splice(index + direction, 0, seat);
                            emitChange();
                            return true;
                        },
                    })),
                ]),
            }),
            new ContextMenuItem({
                name: $t('%a19'),
                icon: 'add',
                childMenu: new ContextMenu([
                    sides.map(({ name, direction }) => new ContextMenuItem({
                        name,
                        childMenu: getInsertMenu(row, row.seats.indexOf(seat) + (direction === 1 ? 1 : 0)),
                    })),
                ]),
            }),
        ]);
    }

    // Multi seat items
    items.push([
        new ContextMenuItem({
            name: $t('%Hg'),
            childMenu: new ContextMenu([
                // An aisle on the plan can be narrow
                [
                    ...(props.zone && selectedSeats.value.every(s => s.isSpace) ? [['¼', 0.5], ['½', 1], ['1', 2], ['1½', 3]] as const : [['1', 2]] as const),
                    ...[['2', 4], ['3', 6], ['4', 8]] as const,
                ].map(([name, blockWidth]) => new ContextMenuItem({ name, action: () => setWidth(blockWidth) })),
                [
                    new ContextMenuItem({
                        name: $t('%RW'),
                        description: $t('%a8Q'),
                        action: () => setWidth(2, 1),
                    }),
                ],
            ]),
        }),
        new ContextMenuItem({
            name: $t('%1LP'),
            childMenu: new ContextMenu([
                [
                    new ContextMenuItem({
                        name: $t('%nH'),
                        selected: !!selectedSeats.value.find(seat => seat.type === SeatType.Seat),
                        action: () => {
                            for (const seat of selectedSeats.value) {
                                seat.type = SeatType.Seat;
                            }
                            emitChange();
                            return true;
                        },
                    }),
                    new ContextMenuItem({
                        name: $t('%UU'),
                        selected: !!selectedSeats.value.find(seat => seat.type === SeatType.Space),
                        action: () => {
                            for (const seat of selectedSeats.value) {
                                seat.type = SeatType.Space;
                            }
                            emitChange();
                            return true;
                        },
                    }),
                ],
            ]),
        }),
        ...(props.zone
            ? [new ContextMenuItem({
                    name: $t('%adG'),
                    childMenu: new ContextMenu([[null, ...Object.values(SeatMarkings)].map(marking => new ContextMenuItem({
                        name: marking ? getSeatMarkingName(marking) : $t('%ahJ'),
                        icon: marking ? seatMarkingIcons[marking] : 'seat',
                        selected: selectedSeats.value.every(s => (s.markings[0] ?? null) === marking),
                        action: () => setMarking(marking),
                    }))]),
                })]
            : [new ContextMenuItem({
                    name: $t('%a8l'),
                    icon: 'disabled-person',
                    selected: selectedSeats.value.some(isDisabledPersonSeat) || null,
                    action: () => {
                        const selected = selectedSeats.value.some(isDisabledPersonSeat);
                        for (const seat of selectedSeats.value) {
                            seat.markings = seat.markings.filter(m => m !== SeatMarkings.DisabledPerson);
                            if (!selected) {
                                seat.markings.push(SeatMarkings.DisabledPerson);
                            }
                        }
                        emitChange();
                        return true;
                    },
                })]),
        ...((props.zone ? selectedSeats.value.some(s => !s.isSpace) : props.seatingPlan.categories.length > 1)
            ? [new ContextMenuItem({
                    name: props.zone ? $t('%aiX') : $t('%M2'),
                    childMenu: new ContextMenu([
                        props.seatingPlan.categories.map((category) => {
                            let allMatching = true;
                            let oneMatching = false;

                            for (const seat of selectedSeats.value) {
                                if (seat.category !== category.id) {
                                    allMatching = false;
                                } else {
                                    oneMatching = true;
                                }
                            }

                            return new ContextMenuItem({
                                name: category.name.toString() || $t('%CL'),
                                selected: allMatching || oneMatching,
                                action: () => {
                                    for (const seat of selectedSeats.value) {
                                        seat.category = category.id;
                                    }
                                    emitChange();
                                    return true;
                                },
                            });
                        }),
                        props.zone ? [new ContextMenuItem({ name: $t('%LN'), icon: 'add', action: addCategory })] : [],
                    ]),
                })]
            : []),
        new ContextMenuItem({
            name: selectedSeats.value.every(s => s.isSpace) ? $t('%afP') : (selectedSeats.value.length > 1 ? $t('%agB') : $t('%a94')),
            icon: 'trash',
            destructive: true,
            action: () => {
                const seatRows = getSeatRows(clonedSeatingPlanSection.value);
                // Selecting a range can add the same seat twice
                for (const seat of new Set(selectedSeats.value)) {
                    const rowIndex = clonedSeatingPlanSection.value.rows.findIndex(r => r.seats.includes(seat));
                    if (rowIndex === -1) {
                        continue;
                    }
                    const row = clonedSeatingPlanSection.value.rows[rowIndex];
                    removeSeat(row, seat);
                    // Became empty?
                    if (row.seats.length === 0 || (props.zone && seatRows.includes(row) && row.seats.every(s => s.isSpace))) {
                        clonedSeatingPlanSection.value.rows.splice(rowIndex, 1);
                    }
                }
                emitChange();
                return true;
            },
        }),
    ]);

    const contextMenu = new ContextMenu([
        ...items,
    ]);
    contextMenu.show({
        clickEvent: event,
    }).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.seat-marquee {
    position: fixed;
    z-index: 100000;
    border: 1px solid $color-primary;
    border-radius: 3px;
    background: $color-primary;
    background: color-mix(in srgb, #{$color-primary} 12%, transparent);
    pointer-events: none;
}

.edit-seating-plan-section-box {
    .zone-buttons {
        display: flex;
        justify-content: center;
        gap: 25px;
        padding: 10px 0;
    }

    .undo-buttons {
        display: flex;
        justify-content: flex-end;
        gap: 15px;
    }
}

.seating-plan-section {
    background: $color-background-shade;
    box-shadow: inset 0px 0px 200px rgba(0, 0, 0, 0.15), inset 0px 2px 10px rgba(0, 0, 0, 0.1);
    border-radius: $border-radius;
    overflow-x: auto;
    margin-bottom: 10px;
    transform: translate3d(0,0,0); // fixes drawing rounding issues, and makes sure the seating section is drawn on its own before rendering in the page

    .padding-box {
        padding: 20px 90px;
    }

    .seating-plan-seats {
        position: relative;
        width: var(--sw);
        height: var(--sh);
        margin: 20px auto;
        contain: layout size;
        will-change: width, height;
    }

    // Room for the arrows around the zone
    &.on-masterplan .seating-plan-seats {
        margin: 100px auto 70px;
        zoom: var(--zoom);

        &.curved {
            margin-top: calc(100px + var(--front));
        }

        &.upside-down {
            margin: 70px auto calc(100px + var(--front));
        }
    }

    // The same background as the example in the steps before
    &.on-masterplan {
        box-shadow: none;
        margin-bottom: 0;
        user-select: none;
    }

    // The last seat stands next to the first one
    .full-circle .row-label.right,
    .without-labels .row-label:not(:focus) {
        display: none;
    }

    &.on-masterplan .seating-plan-seats.curved {

        .seat {
            transform: rotate(var(--angle));

            // The numbers stay upright
            > input, > .icon {
                rotate: calc(-1 * var(--angle));
            }
        }

        .row-label {
            padding: 0;
            text-align: center;

            &.left {
                left: calc(var(--label-left-x) - 20px);
                top: var(--label-left-y);
            }

            &.right {
                left: calc(var(--label-right-x) - 20px);
                right: auto;
                top: var(--label-right-y);
            }
        }

        .add-seat-button {
            &.left {
                left: calc(var(--add-left-x) - 12px);
                top: calc(var(--add-left-y) + var(--rh) / 2 - 12px);
            }

            &.right {
                left: calc(var(--add-right-x) - 12px);
                right: auto;
                top: calc(var(--add-right-y) + var(--rh) / 2 - 12px);
            }
        }
    }

    .row-label {
        position: absolute;
        top: var(--ry);
        width: 40px;
        height: var(--rh);
        line-height: var(--rh);

        text-align: right;
        box-sizing: border-box;
        @extend %style-description;
        contain: layout size;
        border-bottom: 2px solid transparent;

        &:focus {
            @include color-on-background($color-primary, border-color);
        }

        &.left {
            left: -80px;
            padding-right: 10px;
        }

        &.right {
            right: -80px;
            text-align: left;
            padding-left: 10px;
        }

        &.error {
            border: $color-error-border;
            box-shadow: 0 0 0 1px $color-error-border;
            @include color-on-background($color-error);
        }
    }

    .add-seat-button {
        position: absolute !important;
        top: calc(var(--ry) + var(--rh) / 2 - 12px);
        width: 24px;
        height: 24px;
        contain: layout size;
        z-index: 1;
        @include color-on-background($color-primary);

        &.left {
            left: -29px;
        }

        &.right {
            right: -29px;
        }
    }

    .row-background {
        position: absolute;
        height: calc(var(--rh) + 6px);
        top: calc(var(--ry) - 3px);
        left: 0;
        right: 0;
        contain: layout size;
        border-radius: 5px;
        z-index: 2;
        box-sizing: border-box;
        cursor: pointer;
        border: 2px solid transparent;

        &:hover {
            border-color: $color-primary-gray-light;
        }

        &.clickThrough {
            z-index: 0;
        }

        &.selected {
            cursor: inherit;
            @include color-on-background($color-primary, border-color);
            background: $color-primary-background;
        }
    }

    .seating-plan-row:focus-within .row-background.selected {
        border-color: transparent;
        background: transparent;
    }

    .seat {
        position: absolute;
        display: block;
        z-index: 1;
        left: var(--x);
        top: var(--y);
        width: var(--w);
        height: var(--h);
        box-sizing: border-box;
        @extend %style-input-box;
        border-radius: var(--corners, 5px);
        contain: strict;
        will-change: transform, width, height;
        touch-action: manipulation;

        &.selected {
            @include color-on-background($color-primary, (border-color, --ring-color));
            box-shadow: 0 0 0 1px var(--ring-color);
        }

        &.error {
            border-color: $color-error-border;
            box-shadow: 0 0 0 1px $color-error-border;

            &:focus,
            &:focus-within {
                border-color: $color-error-border-focus;
                box-shadow: 0 0 0 1px $color-error-border-focus;
            }
        }

        &.space {
            border: $border-width dashed $color-border;
            border-radius: 5px;
            box-shadow: none;
            background: transparent;

            &:focus, &:focus-within, &.selected {
                border: $border-width solid;
                @include color-on-background($color-primary, (border-color, --ring-color));
                box-shadow: 0 0 0 1px var(--ring-color);
            }

            &:first-child input {
                text-align: left;
            }

            &:last-child input {
                text-align: right;
            }

            &:first-child:last-child input {
                text-align: center;
            }
        }
    }

    .seat > input {
        position: absolute;
        width: calc(var(--w) - 2px);
        height: calc(var(--h) - 2px);
        left: 0;
        top: 0;
        @extend %style-input;
        text-align: center;
        line-height: calc(var(--h) - 2px);
        box-sizing: border-box;
        contain: layout size;
        z-index: 1;
        // Seats without a color keep the color of the text
        @include color-on-background(var(--color));

        &.disabledPerson:not(:focus) {
            font-size: 10px;
            text-align: left;
            line-height: 15px;
            height: 15px;
            padding: 2px;
        }

    }

    .seat > .icon {
        position: absolute;
        left: calc((var(--w) - 18px) / 2 + 3px);
        top: calc((var(--h) - 18px) / 2 + 2px);
        z-index: 0;
        font-size: 18px;

        &:before {
            font-size: 18px;
        }
    }

    .seat > input:focus + .icon {
        display: none;
    }

    .seats > button {

        &:first-child {
            margin-right: auto;
        }

        &:last-child {
            margin-left: auto;
        }
    }

    .button-row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 15px;
    }
}

</style>
