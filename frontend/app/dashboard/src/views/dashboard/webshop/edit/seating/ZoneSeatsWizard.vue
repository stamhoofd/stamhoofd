<template>
    <div class="zone-seats-wizard" data-testid="zone-seats-wizard">
        <STMessageBox v-if="soldSeats" variant="warning" data-testid="sold-seats-warning">
            {{ describeSoldSeats(soldSeats) }} {{ $t('%aiD') }}
        </STMessageBox>
        <STMessageBox v-if="discardsChanges" variant="warning" data-testid="discards-changes">
            {{ $t('%ab8') }}
        </STMessageBox>
        <STMessageBox v-else-if="existing && !onlyNumbering" variant="warning">
            {{ getZoneCategory(section) ? $t('%agC', { seats: formatSeatCount(existing) }) : $t('De {seats} die er nu staan, worden vervangen. Hun prijscategorieën vervallen ook.', { seats: formatSeatCount(existing) }) }}
            {{ hasAccessibleSeats ? $t('%adc') : '' }}
        </STMessageBox>

        <div class="columns">
            <STList v-if="step === 0" class="figures">
                <STRadioListItem v-for="figure of figures" :key="figure.id" :model-value="layout.figure" :value="figure.id" name="zone-figure" :title="figure.name" left-align="center" :data-testid="'figure-' + figure.id" @update:model-value="chooseFigure(figure.id)">
                    <template #right>
                        <ZoneSeatsPreview small :section="figure.section" :zone="figure.zone" :upside-down="upsideDown" />
                    </template>
                </STRadioListItem>
            </STList>
            <div v-else class="settings">
                <template v-if="step === 1">
                    <STInputBox v-if="isTable(layout.figure) && !layout.counts" :label="layout.figure === 'table' ? $t('Zetels aan elke kant') : $t('Zetels rond de tafel')" width="full">
                        <STNumberInput :model-value="layout.first" :label="$t('Aantal zetels')" :min="1" :max="200" :fraction-digits="0" data-testid="table-count-input" @update:model-value="value => setFirst(value ?? 1)" />
                    </STInputBox>
                    <div v-if="!isTable(layout.figure)" class="pair">
                        <STInputBox :label="$t('%aiT')" width="full">
                            <STNumberInput :model-value="layout.rows" :label="$t('%aiT')" :min="1" :max="80" :fraction-digits="0" data-testid="rows-input" @update:model-value="value => setRows(value ?? 1)" />
                        </STInputBox>
                        <STInputBox v-if="sameLength && !layout.counts" :label="$t('%aew')" width="full">
                            <STNumberInput :model-value="layout.first" :label="$t('%aew')" :min="1" :max="200" :fraction-digits="0" data-testid="first-count-input" @update:model-value="value => setFirst(value ?? 1)" />
                        </STInputBox>
                        <STInputBox v-if="layout.figure === 'curved'" :label="$t('%ahe')" width="full">
                            <STNumberInput :model-value="layout.curve" :label="$t('%ahe')" :min="5" :max="360" :fraction-digits="0" suffix="°" data-testid="curve-input" @update:model-value="value => setCurve(value ?? 0)" />
                        </STInputBox>
                        <STInputBox v-if="layout.figure === 'slanted'" :label="$t('%ahS')" width="full">
                            <STNumberInput :model-value="layout.skew" :label="$t('%ahS')" :min="-50" :max="50" :fraction-digits="0" suffix="°" data-testid="skew-input" @update:model-value="value => layout.skew = value ?? 0" />
                        </STInputBox>
                    </div>
                    <!-- Only for this zone: another one can have benches without space, or armchairs -->
                    <STInputBox :label="$t('%ai5')" width="full">
                        <STNumberInput :model-value="seatGap" :label="$t('%ai5')" :min="0" :max="100" :fraction-digits="0" suffix="%" data-testid="wizard-seat-gap-input" @update:model-value="value => seatGap = value ?? 0" />
                    </STInputBox>
                    <div v-if="!sameLength && !layout.counts" class="pair">
                        <STInputBox :label="$t('%ago')" width="full">
                            <STNumberInput :model-value="layout.first" :label="$t('%ago')" :min="1" :max="200" :fraction-digits="0" data-testid="first-count-input" @update:model-value="value => setFirst(value ?? 1)" />
                        </STInputBox>
                        <STInputBox :label="$t('%aii')" width="full">
                            <STNumberInput :model-value="layout.last" :label="$t('%aii')" :min="1" :max="200" :fraction-digits="0" data-testid="last-count-input" @update:model-value="value => setLast(value ?? 1)" />
                        </STInputBox>
                    </div>
                    <STInputBox v-if="!isTable(layout.figure)" :label="$t('%abW')" width="full">
                        <template #default="{ id }">
                            <STDropdown :id="id" v-model="layout.aisles" :label="$t('%abW')" :options="aisleOptions" width="full" data-testid="aisle-dropdown" />
                        </template>
                    </STInputBox>
                    <div v-if="layout.aisles" class="pair">
                        <STInputBox :label="$t('%af6')" width="full">
                            <STNumberInput :model-value="Math.round(layout.aisleWidth * 100)" :label="$t('%af6')" :min="10" :max="5000" :fraction-digits="2" :suffix="layout.aisleWidth === 1 ? $t('%abd') : $t('%ado')" data-testid="wizard-aisle-width-input" @update:model-value="value => layout.aisleWidth = (value || 100) / 100" />
                        </STInputBox>
                        <STInputBox v-if="layout.aisles === 2" :label="$t('%ahp')" width="full">
                            <STNumberInput :model-value="middle" :label="$t('%ahp')" :min="1" :max="200" :fraction-digits="0" data-testid="middle-count-input" @update:model-value="value => layout.middle = value ?? 1" />
                        </STInputBox>
                    </div>
                    <STList v-if="!isTable(layout.figure) || layout.counts">
                        <STCheckboxListItem :model-value="!!layout.counts" :title="$t('%ahi')" data-testid="separate-rows-checkbox" @update:model-value="setSeparateRows($event)">
                            <!-- With the letters of the hall, so every number goes to the right row. They come back in the next step. -->
                            <div v-if="layout.counts && hasRowLabels" class="pair">
                                <STInputBox :label="$t('%afT')" width="full">
                                    <STInput :label="$t('%afT')" :model-value="firstRowText ?? rowNumbering.first" autocomplete="off" @update:model-value="setFirstRow" @blur="firstRowText = null" />
                                </STInputBox>
                                <STInputBox v-if="isLetter(rowNumbering.first)" :label="$t('%acX')" width="full">
                                    <STInput :label="$t('%acX')" :model-value="rowNumbering.skipLetters" :placeholder="$t('%aex')" autocomplete="off" data-testid="skip-letters-count-input" @update:model-value="setSkipLetters" />
                                </STInputBox>
                            </div>
                            <div v-if="layout.counts" class="row-counts" data-testid="row-counts">
                                <InspectorField v-for="(count, index) of getCounts(layout)" :key="index" mark-left :prefix="getRowName(index)" :label="$t('%aaj', { row: getRowName(index) })" :model-value="count" :min="1" :max="200" @update:model-value="setCount(index, $event)" />
                            </div>
                        </STCheckboxListItem>
                    </STList>
                    <!-- Below the counts, because it appears while they are typed -->
                    <STInputBox v-if="!isEven && !layout.aisles" :label="$t('%aan')" width="full">
                        <template #default="{ id }">
                            <STDropdown :id="id" v-model="align" :label="$t('%aan')" :options="alignOptions" width="full" data-testid="align-dropdown" />
                        </template>
                    </STInputBox>
                </template>

                <template v-else>
                    <div :class="{ 'pair wide-left': hasRowLabels }">
                        <STInputBox :label="$t('%aiT')" width="full">
                            <template #default="{ id }">
                                <STDropdown :id="id" :label="$t('%aiT')" :model-value="rowOption" :options="rowOptions" width="full" data-testid="row-order-dropdown" @update:model-value="setRowOption" />
                            </template>
                        </STInputBox>
                        <STInputBox v-if="hasRowLabels" :label="$t('%afT')" width="full">
                            <template #default="{ id }">
                                <STInput :id="id" :model-value="firstRowText ?? rowNumbering.first" autocomplete="off" data-testid="first-row-input" @update:model-value="setFirstRow" @blur="firstRowText = null" />
                            </template>
                        </STInputBox>
                    </div>
                    <STInputBox v-if="isLetter(rowNumbering.first)" :label="$t('%acX')" width="full">
                        <template #default="{ id }">
                            <STInput :id="id" :model-value="rowNumbering.skipLetters" :placeholder="$t('%aeU')" autocomplete="off" data-testid="skip-letters-input" @update:model-value="setSkipLetters" />
                        </template>
                    </STInputBox>
                    <div class="pair wide-left">
                        <STInputBox :label="isCircle ? $t('Volgorde') : $t('%acf')" width="full">
                            <template #default="{ id }">
                                <STDropdown :id="id" :label="isCircle ? $t('Volgorde') : $t('%acf')" :model-value="seatOption" :options="seatOptions" width="full" data-testid="seat-order-dropdown" @update:model-value="setSeatOption" />
                            </template>
                        </STInputBox>
                        <STInputBox v-if="seatNumbering.order !== 'middle' && !seatNumbering.afterSectionId && !seatNumbering.starts" :label="$t('%ac4')" width="full">
                            <STNumberInput :model-value="seatNumbering.start" :label="$t('%ac4')" :min="1" :max="9999" :fraction-digits="0" data-testid="first-seat-input" @update:model-value="value => seatNumbering.start = value ?? 1" />
                        </STInputBox>
                    </div>
                    <STList v-if="hasRowLabels && seatNumbering.order !== 'middle' && !seatNumbering.afterSectionId">
                        <STCheckboxListItem :model-value="!!seatNumbering.starts" :title="$t('%acD')" data-testid="separate-starts-checkbox" @update:model-value="seatNumbering.starts = $event ? rowLabels.map(() => seatNumbering.start) : null">
                            <div v-if="seatNumbering.starts" class="row-counts" data-testid="row-starts">
                                <InspectorField v-for="(row, index) of rowLabels" :key="index" mark-left :prefix="row" :label="$t('%adx', { row })" :model-value="seatNumbering.starts[index] ?? seatNumbering.start" :min="1" :max="9999" @update:model-value="setStart(index, $event)" />
                            </div>
                        </STCheckboxListItem>
                    </STList>
                    <STInputBox v-if="hasRowLabels && continueOptions.length > 1 && seatNumbering.order !== 'middle'" :label="$t('%ag8')" width="full">
                        <template #default="{ id }">
                            <STDropdown :id="id" :label="$t('%ag8')" :model-value="seatNumbering.afterSectionId" :options="continueOptions" width="full" data-testid="continue-dropdown" @update:model-value="setContinue" />
                        </template>
                    </STInputBox>
                </template>
            </div>

            <div class="preview" :class="{ 'upside-down': upsideDown }" data-testid="wizard-preview">
                <span v-if="stageName" class="front" data-testid="wizard-front">{{ stageName }}</span>
                <ZoneSeatsPreview :section="result.section" :zone="result.zone" :upside-down="upsideDown" :numbers="step === 2" />
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { rotate } from '@stamhoofd/components/views/masterplan/camera.ts';
import { getSeatGrid, isUpsideDown, toRadians } from '@stamhoofd/components/views/masterplan/geometry.ts';
import type { SeatingPlanSection } from '@stamhoofd/structures';
import { SeatingMasterplan, SeatingMasterplanZone, SeatingPlan } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STNumberInput from '@stamhoofd/ui/inputs/STNumberInput.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import { computed, reactive, ref } from 'vue';

import type { SeatLayout, ZoneFigure } from './generateSeats.ts';
import { generateSeats, getCounts, getCurrentLayout, getDefaultLayout, getFigure, getMiddle, getRowDistance, getZoneCategory, isTable, shapeZone } from './generateSeats.ts';
import InspectorField from './InspectorField.vue';
import type { RowNumbering, SeatNumbering } from './numbering.ts';
import { applyRowNumbering, applySeatNumbering, defaultSeatNumbering, detectRowNumbering, detectSeatNumbering, getFirstFreeRow, getFirstFreeSeat, getNeighbours, getSeatRows, hasNoRowLabels, isLetter, isRowLabel } from './numbering.ts';
import { describeSoldSeats, formatSeatCount } from './validateMasterplan.ts';
import ZoneSeatsPreview from './ZoneSeatsPreview.vue';

/**
 * Builds the seats of a zone in three steps: the figure, how many seats and their numbers. Nothing changes before the end of
 * the last step. With `onlyNumbering` the seats stay and only get other numbers.
 */
const props = defineProps<{
    seatingPlan: SeatingPlan;
    sectionId: string;
    /** Tickets that are already sold in this zone */
    soldSeats: number;
    onlyNumbering?: boolean;
    /** The seats were changed by hand after the last step */
    discardsChanges?: boolean;
}>();

const section = props.seatingPlan.sections.find(s => s.id === props.sectionId)!;
const zone = props.seatingPlan.masterplan!.zones.find(z => z.sectionId === props.sectionId)!;
const existing = section.seatCount;
/** In percents of the width of a seat */
const seatGap = ref(zone.seatGap);
const landmark = props.seatingPlan.masterplan!.elements.find(e => e.landmark && e.label.length > 0);
const step = defineModel<number>('step', { required: true });

// -- Figure and number of seats

const rowDistance = getRowDistance(props.seatingPlan, props.sectionId);
const layout = reactive<SeatLayout>(existing && !props.onlyNumbering ? getCurrentLayout(section, zone) : getDefaultLayout(zone, getFigure(zone), rowDistance));
/** A new round table is not turned to the stage */
const upsideDown = computed(() => isUpsideDown(props.onlyNumbering ? zone : shapeZone(zone, layout)));
/** The seats go all the way around, so there is no left and right */
const isCircle = computed(() => layout.figure === 'round-table' || (layout.figure === 'curved' && layout.curve >= 360));
/** A table or circle has no front */
const stageName = computed(() => isTable(layout.figure) || isCircle.value ? null : landmark?.label.toString() ?? $t('%aeI'));

/** Every row has the same length, so there is nothing to align */
const isEven = computed(() => new Set(getCounts(layout)).size === 1);
const opposite = { left: 'right', middle: 'middle', right: 'left' } as const;
/** Left and right are the sides on the screen */
const align = computed({
    get: () => upsideDown.value ? opposite[layout.align] : layout.align,
    set: side => layout.align = upsideDown.value ? opposite[side] : side,
});
const alignOptions: DropdownOption<SeatLayout['align']>[] = [
    { value: 'middle', label: $t('%aft') },
    { value: 'left', label: $t('%a7e') },
    { value: 'right', label: $t('%a0Z') },
];
const sameLength = computed(() => layout.figure === 'rectangle' || layout.figure === 'slanted' || isTable(layout.figure));

const defaultRows: RowNumbering = { first: 'A', fromBack: false, skipLetters: '' };
const figures = ([
    ['rectangle', $t('%afw')],
    ['curved', $t('%ahY')],
    ['wider', $t('%aiV')],
    ['narrower', $t('%acR')],
    ['slanted', $t('%afR')],
    ['round-table', $t('Ronde tafel')],
    ['table', $t('Rechte tafel')],
] as [ZoneFigure, string][]).map(([id, name]) => {
    // A small zone, drawn with the same code
    const small = SeatingMasterplanZone.create({ sectionId: '', width: 340, height: 230 });
    return { id, name, ...generateSeats(SeatingPlan.create({}), small, { ...getDefaultLayout(small, id), curve: 60, ...(isTable(id) ? { first: 6, last: 6 } : {}) }, defaultRows, defaultSeatNumbering) };
});

/** Chosen by hand, so another curve does not change them */
let hasOwnCounts = !!existing;

/** A longer curve has room for other rows */
function setCurve(curve: number) {
    layout.curve = curve;
    if (!hasOwnCounts) {
        const { rows, first, last } = getDefaultLayout(zone, 'curved', rowDistance, Math.max(1, curve));
        Object.assign(layout, { rows, first, last });
    }
}

const hasAccessibleSeats = section.rows.some(r => r.seats.some(s => s.accessibility));

function chooseFigure(figure: ZoneFigure) {
    hasOwnCounts = false;
    const wasTable = isTable(layout.figure);
    const wasRound = layout.figure === 'round-table';
    Object.assign(layout, getDefaultLayout(zone, figure, rowDistance));
    if (!hasOwnRows.value && wasTable !== isTable(figure)) {
        changeRows(isTable(figure) ? 'none' : 'letters');
    }
    if (wasRound !== (figure === 'round-table')) {
        // Clockwise around a table, and otherwise from the left side of the screen
        seatNumbering.fromRight = figure === 'round-table' || upsideDown.value;
    }
}

const middle = computed(() => {
    const counts = getCounts(layout);
    return getMiddle(layout, counts, Math.max(...counts));
});

function setFirst(count: number) {
    hasOwnCounts = true;
    layout.first = count;
    if (sameLength.value) {
        layout.last = count;
    }
}

function setLast(count: number) {
    hasOwnCounts = true;
    layout.last = count;
}

function setRows(rows: number) {
    hasOwnCounts = true;
    layout.rows = rows;
    if (layout.counts) {
        // Halfway typing 12 there is one row: the other numbers are kept
        const last = layout.counts[layout.counts.length - 1];
        layout.counts = Array.from({ length: Math.max(rows, layout.counts.length) }, (_, i) => layout.counts![i] ?? last);
    }
}

function setSeparateRows(isSeparate: boolean) {
    hasOwnCounts = true;
    layout.counts = isSeparate ? getCounts(layout) : null;
}

function setCount(index: number, count: number) {
    layout.counts = layout.counts!.map((c, i) => i === index ? count : c);
}

const aisleOptions: DropdownOption<0 | 1 | 2>[] = [
    { value: 0, label: $t('%aeT') },
    { value: 1, label: $t('%acO') },
    { value: 2, label: $t('%aeR') },
];

// -- Numbers

const rowNumbering = reactive<RowNumbering>(existing ? detectRowNumbering(section) ?? defaultRows : { ...defaultRows, first: getFirstFreeRow(props.seatingPlan, section) });
/** Starts at the left side of the screen */
const newSeatNumbering: SeatNumbering = { ...defaultSeatNumbering, fromRight: layout.figure === 'round-table' || upsideDown.value };
const currentSeatNumbering = existing ? detectSeatNumbering(section, zone, props.seatingPlan) : null;
const seatNumbering = reactive<SeatNumbering>({ ...(currentSeatNumbering ?? newSeatNumbering) });
const firstFreeSeat = getFirstFreeSeat(props.seatingPlan.sections.filter(s => s.id !== props.sectionId));
if (!rowNumbering.first && !seatNumbering.continueRows) {
    if (currentSeatNumbering && !currentSeatNumbering.starts && getSeatRows(section).length === 1) {
        // A single row has no next row yet. It keeps its numbers, which can already be on tickets.
        seatNumbering.continueRows = true;
    } else {
        removeRowLabels();
    }
}

const rowOptions: DropdownOption<string>[] = [
    { value: 'letters', label: 'A, B, C', description: $t('%afH') },
    { value: 'letters-back', label: 'C, B, A', description: $t('%ah9') },
    { value: 'numbers', label: '1, 2, 3', description: $t('%afH') },
    { value: 'numbers-back', label: '3, 2, 1', description: $t('%ah9') },
    { value: 'none', label: $t('Geen rijen'), description: $t('Elke zetel heeft een ander nummer, bv. aan een tafel') },
];
const hasRowLabels = computed(() => !!rowNumbering.first);
const rowOption = computed(() => !hasRowLabels.value ? 'none' : (isLetter(rowNumbering.first) ? 'letters' : 'numbers') + (rowNumbering.fromBack ? '-back' : ''));

/** Chosen by hand, so continuing the numbers of another zone does not change them */
const hasOwnRows = ref(false);

function setRowOption(option: string) {
    hasOwnRows.value = true;
    changeRows(option);
}

function changeRows(option: string) {
    if (option === 'none') {
        Object.assign(rowNumbering, defaultRows, { first: '' });
        removeRowLabels();
        return;
    }
    if (!hasRowLabels.value) {
        Object.assign(seatNumbering, { start: 1, continueRows: false });
    }
    const letters = option.startsWith('letters');
    if (!hasRowLabels.value || letters !== isLetter(rowNumbering.first)) {
        rowNumbering.first = letters ? getFirstFreeRow(props.seatingPlan, section) : '1';
    }
    rowNumbering.fromBack = option.endsWith('-back');
}

/** Without rows no other seat of the hall can have the same number */
function removeRowLabels() {
    Object.assign(seatNumbering, { order: seatNumbering.order === 'middle' ? 'all' : seatNumbering.order, start: firstFreeSeat, starts: null, afterSectionId: null, continueRows: true });
}

function setSkipLetters(text: string) {
    hasOwnRows.value = true;
    rowNumbering.skipLetters = text.toUpperCase().replace(/[^A-Z]/g, '');
}

/** What is being typed, which can be empty or not a row yet */
const firstRowText = ref<string | null>(null);

function setFirstRow(text: string) {
    firstRowText.value = text;
    const first = text.trim().toUpperCase();
    if (isRowLabel(first)) {
        hasOwnRows.value = true;
        rowNumbering.first = first;
    }
}

const allSeatOptions: DropdownOption<string>[] = [
    { value: 'all', label: '1, 2, 3, 4', description: $t('%aaP') },
    { value: 'all-right', label: '4, 3, 2, 1', description: $t('%abl') },
    { value: 'middle', label: '5, 3, 1, 2, 4, 6', description: $t('%afx') },
    { value: 'middle-right', label: '6, 4, 2, 1, 3, 5', description: $t('%abM') },
    { value: 'outside', label: '1, 3, 5, 6, 4, 2', description: $t('%acy') },
    { value: 'outside-right', label: '2, 4, 6, 5, 3, 1', description: $t('%acC') },
    { value: 'odd', label: '1, 3, 5, 7', description: $t('%adZ') },
    { value: 'odd-right', label: '7, 5, 3, 1', description: $t('%ahw') },
    { value: 'even', label: '2, 4, 6, 8', description: $t('%afj') },
    { value: 'even-right', label: '8, 6, 4, 2', description: $t('%adI') },
];
/** The right of the screen is clockwise, unless the table is turned */
const roundOptions = computed<DropdownOption<string>[]>(() => [
    { value: upsideDown.value ? 'all' : 'all-right', label: $t('Met de klok mee') },
    { value: upsideDown.value ? 'all-right' : 'all', label: $t('Tegen de klok in') },
]);
/** From the middle every row starts with the same numbers */
const seatOptions = computed(() => isCircle.value ? [...roundOptions.value, ...allSeatOptions.filter(o => !o.value.startsWith('all') && !o.value.startsWith('middle'))] : allSeatOptions.filter(o => hasRowLabels.value || !o.value.startsWith('middle')));
/** Left and right are the sides on the screen */
const seatOption = computed(() => seatNumbering.order + (seatNumbering.fromRight !== upsideDown.value ? '-right' : ''));

function setSeatOption(option: string) {
    const [order, right] = option.split('-') as [SeatNumbering['order'], string?];
    // Even numbers start at 2, but back to all numbers the first seat is 1 again
    const start = seatNumbering.start <= 2 || order === 'middle' ? 1 : seatNumbering.start;
    Object.assign(seatNumbering, { order, fromRight: !!right !== upsideDown.value, start, starts: order === 'middle' ? null : seatNumbering.starts, afterSectionId: order === 'middle' ? null : seatNumbering.afterSectionId });
}

const continueOptions = computed<DropdownOption<string | null>[]>(() => {
    const others = (props.onlyNumbering ? getNeighbours(props.seatingPlan, section) : props.seatingPlan.sections.filter(s => s.id !== props.sectionId && s.seatCount)).filter(s => !hasNoRowLabels(s.rows));
    return [
        { value: null, label: $t('%ahg') },
        ...others.map(s => ({ value: s.id, label: $t('%ac0', { name: s.name.toString() || $t('%ahd') }), description: $t('Elke rij telt verder na dezelfde rij in die zone') })),
    ];
});

/** The row of the other zone at the same height as the first row of this zone */
function getNearestRow(other: SeatingPlanSection) {
    const place = props.seatingPlan.masterplan!.zones.find(z => z.sectionId === other.id);
    if (!place) {
        return 0;
    }
    const { y } = rotate({ x: zone.x - place.x, y: zone.y - place.y }, -toRadians(place.rotation));
    return Math.max(0, Math.round(y / getSeatGrid(other, place).row));
}

function setContinue(afterSectionId: string | null) {
    const after = props.seatingPlan.sections.find(s => s.id === afterSectionId);
    const rows = after && !props.onlyNumbering && !hasOwnRows.value ? detectRowNumbering(after) : null;
    if (rows) {
        // The first row stands next to one of the rows of the other zone
        const labels = getSeatRows(after!).map(r => r.label);
        const index = Math.min(getNearestRow(after!), labels.length - 1);
        const first = labels[rows.fromBack ? Math.min(index + layout.rows, labels.length) - 1 : index];
        Object.assign(rowNumbering, rows, { first });
    }
    Object.assign(seatNumbering, { start: 1, starts: null, afterSectionId });
}

function setStart(index: number, start: number) {
    seatNumbering.starts = rowLabels.value.map((_, i) => i === index ? start : seatNumbering.starts![i] ?? seatNumbering.start);
}

// -- Result

const result = computed(() => {
    if (!props.onlyNumbering) {
        const start = zone.clone();
        start.seatGap = seatGap.value;
        return generateSeats(props.seatingPlan, start, layout, rowNumbering, seatNumbering);
    }
    const changed = section.clone();
    applyRowNumbering(changed, rowNumbering);
    applySeatNumbering(changed, zone, seatNumbering, props.seatingPlan);
    return { section: changed, zone, masterplan: props.seatingPlan.masterplan ?? SeatingMasterplan.create({}) };
});

const rowLabels = computed(() => getSeatRows(result.value.section).map(r => r.label));

/** Without a label it is the first, second... row */
function getRowName(index: number) {
    return result.value.section.rows[index]?.label || (index + 1).toString();
}

const summary = computed(() => formatSeatCount(result.value.section.seatCount));

/** Changes when something else is chosen */
const settings = computed(() => JSON.stringify([layout, seatGap.value, rowNumbering, seatNumbering]));

defineExpose({ result, summary, settings });
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.zone-seats-wizard {
    gap: 15px;

    .figures .zone-seats-preview {
        width: 56px;
        height: 38px;

        .preview-seat {
            fill: $color-gray-3;
            stroke: none;
        }
    }

    .figures .st-list-item:has(input:checked) .zone-seats-preview .preview-seat {
        fill: $color-primary;
    }

    > .columns {
        display: grid;
        grid-template-columns: 330px minmax(0, 1fr);
        gap: 40px;
        flex-grow: 1;

        > .preview {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            box-sizing: border-box;
            min-height: 0;
            padding: 20px;
            border-radius: $border-radius;
            background: $color-background-shade;

            // The name of the stage is on the side where it is on the plan
            &.upside-down {
                flex-direction: column-reverse;
            }

            // Looks like the stage on the plan
            > .front {
                box-sizing: border-box;
                min-width: 45%;
                padding: 9px 20px;
                border-radius: 6px;
                background: $color-background-shade-darker;
                font-size: 13px;
                font-weight: $font-weight-semibold;
                text-align: center;
                color: $color-dark-lighter;
            }

            > .zone-seats-preview {
                flex: 0 1 auto;
                height: auto;
                min-height: 0;
            }
        }
    }

    .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        column-gap: 15px;

        &.wide-left {
            grid-template-columns: 1fr 100px;
        }
    }

    .row-counts {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
    }
}
</style>
