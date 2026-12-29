<template>
    <div class="zone-seats-wizard" data-testid="zone-seats-wizard">
        <STMessageBox v-if="soldSeats" variant="warning" data-testid="sold-seats-warning">
            {{ describeSoldSeats(soldSeats) }} {{ $t('Verander de nummers liever niet meer, want ze staan op de tickets.') }}
        </STMessageBox>
        <STMessageBox v-if="discardsChanges" variant="warning" data-testid="discards-changes">
            {{ $t('Wat je zelf hebt bijgestuurd, vervalt als je de zetels opnieuw plaatst.') }}
        </STMessageBox>
        <STMessageBox v-else-if="existing && !onlyNumbering" variant="warning">
            {{ getZoneCategory(section) ? $t('De {seats} die er nu staan, worden vervangen.', { seats: formatSeatCount(existing) }) : $t('De {seats} die er nu staan, worden vervangen. Hun prijscategorieën vervallen ook.', { seats: formatSeatCount(existing) }) }}
            {{ hasAccessibleSeats ? $t('Duid plaatsen voor een rolstoel of beperkte mobiliteit daarna opnieuw aan.') : '' }}
        </STMessageBox>

        <div class="columns">
            <STList v-if="step === 0" class="figures">
                <STListItem v-for="figure of figures" :key="figure.id" element-name="label" selectable left-align="center" :data-testid="'figure-' + figure.id">
                    <template #left>
                        <STRadio :model-value="layout.figure" :value="figure.id" name="zone-figure" @update:model-value="chooseFigure(figure.id)" />
                    </template>
                    <STListItemTitle :title="figure.name" />
                    <template #right>
                        <ZoneSeatsPreview small :section="figure.section" :zone="figure.zone" :upside-down="upsideDown" />
                    </template>
                </STListItem>
            </STList>
            <div v-else class="settings">
                <template v-if="step === 1">
                    <div class="pair">
                        <STInputBox :label="$t('Rijen')" width="full">
                            <STNumberInput :model-value="layout.rows" :label="$t('Rijen')" :min="1" :max="80" :fraction-digits="0" data-testid="rows-input" @update:model-value="value => setRows(value ?? 1)" />
                        </STInputBox>
                        <STInputBox v-if="sameLength && !layout.counts" :label="$t('Zetels per rij')" width="full">
                            <STNumberInput :model-value="layout.first" :label="$t('Zetels per rij')" :min="1" :max="200" :fraction-digits="0" data-testid="first-count-input" @update:model-value="value => setFirst(value ?? 1)" />
                        </STInputBox>
                        <STInputBox v-if="layout.figure === 'curved'" :label="$t('Buiging')" width="full">
                            <STNumberInput :model-value="layout.curve" :label="$t('Buiging')" :min="5" :max="180" :fraction-digits="0" suffix="°" data-testid="curve-input" @update:model-value="value => layout.curve = value ?? 0" />
                        </STInputBox>
                        <STInputBox v-if="layout.figure === 'slanted'" :label="$t('Schuinte')" width="full">
                            <STNumberInput :model-value="layout.skew" :label="$t('Schuinte')" :min="-50" :max="50" :fraction-digits="0" suffix="°" data-testid="skew-input" @update:model-value="value => layout.skew = value ?? 0" />
                        </STInputBox>
                    </div>
                    <!-- Only for this zone: another one can have benches without space, or armchairs -->
                    <STInputBox :label="$t('Ruimte tussen de zetels')" width="full">
                        <STNumberInput :model-value="seatGap" :label="$t('Ruimte tussen de zetels')" :min="0" :max="100" :fraction-digits="0" suffix="%" data-testid="wizard-seat-gap-input" @update:model-value="value => seatGap = value ?? 0" />
                    </STInputBox>
                    <div v-if="!sameLength && !layout.counts" class="pair">
                        <STInputBox :label="$t('Zetels vooraan')" width="full">
                            <STNumberInput :model-value="layout.first" :label="$t('Zetels vooraan')" :min="1" :max="200" :fraction-digits="0" data-testid="first-count-input" @update:model-value="value => setFirst(value ?? 1)" />
                        </STInputBox>
                        <STInputBox :label="$t('Zetels achteraan')" width="full">
                            <STNumberInput :model-value="layout.last" :label="$t('Zetels achteraan')" :min="1" :max="200" :fraction-digits="0" data-testid="last-count-input" @update:model-value="value => layout.last = value ?? 1" />
                        </STInputBox>
                    </div>
                    <STInputBox :label="$t('Gangen')" width="full">
                        <template #default="{ id }">
                            <STDropdown :id="id" v-model="layout.aisles" :label="$t('Gangen')" :options="aisleOptions" width="full" data-testid="aisle-dropdown" />
                        </template>
                    </STInputBox>
                    <div v-if="layout.aisles" class="pair">
                        <STInputBox :label="$t('Breedte van de gang')" width="full">
                            <STNumberInput :model-value="Math.round(layout.aisleWidth * 100)" :label="$t('Breedte van de gang')" :min="10" :max="5000" :fraction-digits="2" :suffix="layout.aisleWidth === 1 ? $t('zetel') : $t('zetels')" data-testid="wizard-aisle-width-input" @update:model-value="value => layout.aisleWidth = (value || 100) / 100" />
                        </STInputBox>
                        <STInputBox v-if="layout.aisles === 2" :label="$t('Zetels ertussen')" width="full">
                            <STNumberInput :model-value="middle" :label="$t('Zetels ertussen')" :min="1" :max="200" :fraction-digits="0" data-testid="middle-count-input" @update:model-value="value => layout.middle = value ?? 1" />
                        </STInputBox>
                    </div>
                    <STList>
                        <STCheckboxListItem :model-value="!!layout.counts" :title="$t('Elke rij apart instellen')" data-testid="separate-rows-checkbox" @update:model-value="layout.counts = $event ? getCounts(layout) : null">
                            <!-- With the letters of the hall, so every number goes to the right row. They come back in the next step. -->
                            <div v-if="layout.counts" class="pair">
                                <STInputBox :label="$t('Eerste rij')" width="full">
                                    <STInput :label="$t('Eerste rij')" :model-value="firstRowText ?? rowNumbering.first" autocomplete="off" @update:model-value="setFirstRow" @blur="firstRowText = null" />
                                </STInputBox>
                                <STInputBox v-if="isLetter(rowNumbering.first)" :label="$t('Letters overslaan')" width="full">
                                    <STInput :label="$t('Letters overslaan')" :model-value="rowNumbering.skipLetters" :placeholder="$t('Bv. IO')" autocomplete="off" data-testid="skip-letters-count-input" @update:model-value="setSkipLetters" />
                                </STInputBox>
                            </div>
                            <div v-if="layout.counts" class="row-counts" data-testid="row-counts">
                                <InspectorField v-for="(count, index) of getCounts(layout)" :key="index" mark-left :prefix="result.section.rows[index]?.label" :label="$t('Zetels op rij {row}', { row: result.section.rows[index]?.label ?? '' })" :model-value="count" :min="1" :max="200" @update:model-value="setCount(index, $event)" />
                            </div>
                        </STCheckboxListItem>
                    </STList>
                    <!-- Below the counts, because it appears while they are typed -->
                    <STInputBox v-if="!isEven && !layout.aisles" :label="$t('Kortere rijen')" width="full">
                        <template #default="{ id }">
                            <STDropdown :id="id" v-model="align" :label="$t('Kortere rijen')" :options="alignOptions" width="full" data-testid="align-dropdown" />
                        </template>
                    </STInputBox>
                </template>

                <template v-else>
                    <div class="pair wide-left">
                        <STInputBox :label="$t('Rijen')" width="full">
                            <template #default="{ id }">
                                <STDropdown :id="id" :label="$t('Rijen')" :model-value="rowOption" :options="rowOptions" width="full" data-testid="row-order-dropdown" @update:model-value="setRowOption" />
                            </template>
                        </STInputBox>
                        <STInputBox :label="$t('Eerste rij')" width="full">
                            <template #default="{ id }">
                                <STInput :id="id" :model-value="firstRowText ?? rowNumbering.first" autocomplete="off" data-testid="first-row-input" @update:model-value="setFirstRow" @blur="firstRowText = null" />
                            </template>
                        </STInputBox>
                    </div>
                    <STInputBox v-if="isLetter(rowNumbering.first)" :label="$t('Letters overslaan')" width="full">
                        <template #default="{ id }">
                            <STInput :id="id" :model-value="rowNumbering.skipLetters" :placeholder="$t('Bv. IO, die lijken op 1 en 0')" autocomplete="off" data-testid="skip-letters-input" @update:model-value="setSkipLetters" />
                        </template>
                    </STInputBox>
                    <div class="pair wide-left">
                        <STInputBox :label="$t('Zetels, van links naar rechts')" width="full">
                            <template #default="{ id }">
                                <STDropdown :id="id" :label="$t('Zetels, van links naar rechts')" :model-value="seatOption" :options="seatOptions" width="full" data-testid="seat-order-dropdown" @update:model-value="setSeatOption" />
                            </template>
                        </STInputBox>
                        <STInputBox v-if="seatNumbering.order !== 'middle' && !seatNumbering.afterSectionId && !seatNumbering.starts" :label="$t('Eerste zetel')" width="full">
                            <STNumberInput :model-value="seatNumbering.start" :label="$t('Eerste zetel')" :min="1" :max="9999" :fraction-digits="0" data-testid="first-seat-input" @update:model-value="value => seatNumbering.start = value ?? 1" />
                        </STInputBox>
                    </div>
                    <STList v-if="seatNumbering.order !== 'middle' && !seatNumbering.afterSectionId">
                        <STCheckboxListItem :model-value="!!seatNumbering.starts" :title="$t('Eerste zetel per rij instellen')" data-testid="separate-starts-checkbox" @update:model-value="seatNumbering.starts = $event ? rowLabels.map(() => seatNumbering.start) : null">
                            <div v-if="seatNumbering.starts" class="row-counts" data-testid="row-starts">
                                <InspectorField v-for="(row, index) of rowLabels" :key="index" mark-left :prefix="row" :label="$t('Eerste zetel op rij {row}', { row })" :model-value="seatNumbering.starts[index] ?? seatNumbering.start" :min="1" :max="9999" @update:model-value="setStart(index, $event)" />
                            </div>
                        </STCheckboxListItem>
                    </STList>
                    <STInputBox v-if="continueOptions.length > 1 && seatNumbering.order !== 'middle'" :label="$t('Doornummeren')" width="full">
                        <template #default="{ id }">
                            <STDropdown :id="id" :label="$t('Doornummeren')" :model-value="seatNumbering.afterSectionId" :options="continueOptions" width="full" data-testid="continue-dropdown" @update:model-value="setContinue" />
                        </template>
                    </STInputBox>
                </template>
            </div>

            <div class="preview" :class="{ 'upside-down': upsideDown }" data-testid="wizard-preview">
                <span class="front">{{ stageName }}</span>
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
import STRadio from '@stamhoofd/ui/inputs/STRadio.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import { computed, reactive, ref } from 'vue';

import type { SeatLayout, ZoneFigure } from './generateSeats.ts';
import { generateSeats, getCounts, getCurrentLayout, getDefaultLayout, getFigure, getMiddle, getRowDistance, getZoneCategory } from './generateSeats.ts';
import InspectorField from './InspectorField.vue';
import type { RowNumbering, SeatNumbering } from './numbering.ts';
import { applyRowNumbering, applySeatNumbering, defaultSeatNumbering, detectRowNumbering, detectSeatNumbering, getFirstFreeRow, getNeighbours, getSeatRows, isLetter, isRowLabel } from './numbering.ts';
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
const upsideDown = isUpsideDown(zone);
const stageName = props.seatingPlan.masterplan!.elements.find(e => e.landmark && e.label)?.label ?? $t('Voorkant');
const step = defineModel<number>('step', { required: true });

// -- Figure and number of seats

const rowDistance = getRowDistance(props.seatingPlan, props.sectionId);
const layout = reactive<SeatLayout>(existing && !props.onlyNumbering ? getCurrentLayout(section, zone) : getDefaultLayout(zone, getFigure(zone), rowDistance));

/** Every row has the same length, so there is nothing to align */
const isEven = computed(() => new Set(getCounts(layout)).size === 1);
const opposite = { left: 'right', middle: 'middle', right: 'left' } as const;
/** Left and right are the sides on the screen */
const align = computed({
    get: () => upsideDown ? opposite[layout.align] : layout.align,
    set: side => layout.align = upsideDown ? opposite[side] : side,
});
const alignOptions: DropdownOption<SeatLayout['align']>[] = [
    { value: 'middle', label: $t('In het midden') },
    { value: 'left', label: $t('Links') },
    { value: 'right', label: $t('Rechts') },
];
const sameLength = computed(() => layout.figure === 'rectangle' || layout.figure === 'slanted');

const defaultRows: RowNumbering = { first: 'A', fromBack: false, skipLetters: '' };
const figures = ([
    ['rectangle', $t('Rechthoek')],
    ['curved', $t('Gebogen rond het podium')],
    ['wider', $t('Breder naar achteren')],
    ['narrower', $t('Smaller naar achteren')],
    ['slanted', $t('Schuin')],
] as [ZoneFigure, string][]).map(([id, name]) => {
    // A small zone, drawn with the same code
    const small = SeatingMasterplanZone.create({ sectionId: '', width: 340, height: 230 });
    return { id, name, ...generateSeats(SeatingPlan.create({}), small, { ...getDefaultLayout(small, id), curve: 60 }, defaultRows, defaultSeatNumbering) };
});

const hasAccessibleSeats = section.rows.some(r => r.seats.some(s => s.accessibility));

function chooseFigure(figure: ZoneFigure) {
    Object.assign(layout, getDefaultLayout(zone, figure, rowDistance));
}

const middle = computed(() => {
    const counts = getCounts(layout);
    return getMiddle(layout, counts, Math.max(...counts));
});

function setFirst(count: number) {
    layout.first = count;
    if (sameLength.value) {
        layout.last = count;
    }
}

function setRows(rows: number) {
    layout.rows = rows;
    if (layout.counts) {
        // Halfway typing 12 there is one row: the other numbers are kept
        const last = layout.counts[layout.counts.length - 1];
        layout.counts = Array.from({ length: Math.max(rows, layout.counts.length) }, (_, i) => layout.counts![i] ?? last);
    }
}

function setCount(index: number, count: number) {
    layout.counts = layout.counts!.map((c, i) => i === index ? count : c);
}

const aisleOptions: DropdownOption<0 | 1 | 2>[] = [
    { value: 0, label: $t('Geen gang') },
    { value: 1, label: $t('Eén gang in het midden') },
    { value: 2, label: $t('Twee gangen, links en rechts') },
];

// -- Numbers

const rowNumbering = reactive<RowNumbering>(existing ? detectRowNumbering(section) ?? defaultRows : { ...defaultRows, first: getFirstFreeRow(props.seatingPlan, section) });
/** Starts at the left side of the screen */
const newSeatNumbering: SeatNumbering = { ...defaultSeatNumbering, fromRight: upsideDown };
const seatNumbering = reactive<SeatNumbering>({ ...(existing ? detectSeatNumbering(section, zone, props.seatingPlan) ?? newSeatNumbering : newSeatNumbering) });

const rowOptions: DropdownOption<string>[] = [
    { value: 'letters', label: 'A, B, C', description: $t('Begint vooraan') },
    { value: 'letters-back', label: 'C, B, A', description: $t('Begint achteraan') },
    { value: 'numbers', label: '1, 2, 3', description: $t('Begint vooraan') },
    { value: 'numbers-back', label: '3, 2, 1', description: $t('Begint achteraan') },
];
const rowOption = computed(() => (isLetter(rowNumbering.first) ? 'letters' : 'numbers') + (rowNumbering.fromBack ? '-back' : ''));

/** Chosen by hand, so continuing the numbers of another zone does not change them */
const hasOwnRows = ref(false);

function setRowOption(option: string) {
    hasOwnRows.value = true;
    const letters = option.startsWith('letters');
    if (letters !== isLetter(rowNumbering.first)) {
        rowNumbering.first = letters ? getFirstFreeRow(props.seatingPlan, section) : '1';
    }
    rowNumbering.fromBack = option.endsWith('-back');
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

const seatOptions: DropdownOption<string>[] = [
    { value: 'all', label: '1, 2, 3, 4', description: $t('Start links') },
    { value: 'all-right', label: '4, 3, 2, 1', description: $t('Start rechts') },
    { value: 'middle', label: '5, 3, 1, 2, 4, 6', description: $t('Vanuit het midden, oneven links') },
    { value: 'middle-right', label: '6, 4, 2, 1, 3, 5', description: $t('Vanuit het midden, oneven rechts') },
    { value: 'outside', label: '1, 3, 5, 6, 4, 2', description: $t('Van buiten naar het midden, oneven links') },
    { value: 'outside-right', label: '2, 4, 6, 5, 3, 1', description: $t('Van buiten naar het midden, oneven rechts') },
    { value: 'odd', label: '1, 3, 5, 7', description: $t('Alleen oneven, start links') },
    { value: 'odd-right', label: '7, 5, 3, 1', description: $t('Alleen oneven, start rechts') },
    { value: 'even', label: '2, 4, 6, 8', description: $t('Alleen even, start links') },
    { value: 'even-right', label: '8, 6, 4, 2', description: $t('Alleen even, start rechts') },
];
/** Left and right are the sides on the screen */
const seatOption = computed(() => seatNumbering.order + (seatNumbering.fromRight !== upsideDown ? '-right' : ''));

function setSeatOption(option: string) {
    const [order, right] = option.split('-') as [SeatNumbering['order'], string?];
    // Even numbers start at 2, but back to all numbers the first seat is 1 again
    const start = seatNumbering.start <= 2 || order === 'middle' ? 1 : seatNumbering.start;
    Object.assign(seatNumbering, { order, fromRight: !!right !== upsideDown, start, starts: order === 'middle' ? null : seatNumbering.starts, afterSectionId: order === 'middle' ? null : seatNumbering.afterSectionId });
}

const continueOptions = computed<DropdownOption<string | null>[]>(() => {
    const others = props.onlyNumbering ? getNeighbours(props.seatingPlan, section) : props.seatingPlan.sections.filter(s => s.id !== props.sectionId && s.seatCount);
    return [
        { value: null, label: $t('Niet doornummeren') },
        ...others.map(s => ({ value: s.id, label: $t('Na {name}', { name: s.name || $t('Zone zonder naam') }), description: $t('Elke rij telt verder na dezelfde rij in die zone') })),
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

        path {
            fill: $color-gray-3;
            stroke: none;
        }
    }

    .figures .st-list-item:has(input:checked) .zone-seats-preview path {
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
