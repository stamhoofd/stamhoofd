<template>
    <div class="edit-zone-seats-view" :style="{ '--zone-width': editing ? zoneWidth + 'px' : undefined }" data-testid="edit-zone-seats-view">
        <STSteps v-if="showSteps" class="progress" :titles="steps" :current="step" :can-continue="step === numberStep && isPlaced" @select="step = $event" />
        <!-- The steps are in the navigation bar, where the title would appear while scrolling -->
        <SaveView :title="showSteps ? '' : title" :action="action" :actions="actions" :back="numbering || (showSteps && (step > 0 || beforeRebuild)) ? goBack : null" @save="next">
            <template v-if="editing" #navigation-buttons>
                <STButton v-tooltip="$t('Ongedaan maken')" variant="icon" icon="undo" :label="$t('Ongedaan maken')" :disabled="!undoStack.length" data-testid="seats-undo-button" @click="undo" />
                <STButton v-tooltip="$t('Opnieuw')" variant="icon" icon="redo" :label="$t('Opnieuw')" :disabled="!redoStack.length" @click="redo" />
            </template>

            <STTitle>{{ title }}</STTitle>
            <p>{{ description }}</p>

            <!-- Stays when you change the seats yourself, so you can still go back to an earlier step -->
            <ZoneSeatsWizard v-if="building" v-show="!editing && !numbering" ref="wizard" :key="buildKey" :step="step" :seating-plan="startPlan" :section-id="sectionId" :sold-seats="soldSeats.length" :discards-changes="changedByHand && !isPlaced" />
            <ZoneSeatsWizard v-if="numbering" ref="renumbering" :step="numberStep" :seating-plan="patched" :section-id="sectionId" :sold-seats="soldSeats.length" only-numbering />

            <template v-if="editing">
                <STMessageBox v-if="soldSeats.length" variant="warning">
                    {{ describeSoldSeats(soldSeats.length) }} {{ $t('Verander de nummers liever niet meer, want ze staan op de tickets.') }}
                </STMessageBox>
                <STMessageBox v-if="problem && showProblem" variant="error" data-testid="zone-problem">
                    {{ problem }}
                </STMessageBox>

                <EditSeatingPlanSectionBox :key="boxKey" :seating-plan="enlarged.seatingPlan" :seating-plan-section="section" :zone="enlarged.zone" :validator="errors.validator" @patch="changeSeats" @add-category="addCategory" />
            </template>

            <template v-if="editing || step > 0 || numbering" #left>
                <STSecondaryText v-if="!problem" :label="summary" data-testid="seat-count" />
                <span v-else class="problem">{{ problem }}</span>
            </template>
        </SaveView>
    </div>
</template>

<script lang="ts" setup>
import { useFocused, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { SecondaryViewAction } from '@stamhoofd/components/navigation/viewActions.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { describeSeats } from '@stamhoofd/components/helpers/seatSelectionText.ts';
import { getNormalScale, getZoneExtent, keepSeatSize, scaleMasterplan } from '@stamhoofd/components/views/masterplan/geometry.ts';
import type { ReservedSeat, SeatingMasterplanZone } from '@stamhoofd/structures';
import { SeatingMasterplan, SeatingPlan, SeatingPlanCategory, SeatingPlanSection } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSteps from '@stamhoofd/ui/navigation/STSteps.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue';

import EditSeatingPlanSectionBox from './EditSeatingPlanSectionBox.vue';
import { describeSoldSeats, findMovedSeats, formatSeatCount, getZoneProblem } from './validateMasterplan.ts';
import ZoneSeatsWizard from './ZoneSeatsWizard.vue';

/** The seats of one zone of the masterplan. A new zone starts with the wizard, afterwards every seat can be changed. */
const props = defineProps<{
    seatingPlan: SeatingPlan;
    sectionId: string;
    soldSeats: ReservedSeat[];
    saveHandler: (patch: AutoEncoderPatchType<SeatingPlan>) => void;
}>();

const errors = useErrors();
const pop = usePop();
const present = usePresent();
const isFocused = useFocused();
const { patch, patched, addPatch, hasChanges } = usePatch(props.seatingPlan);
const section = computed(() => patched.value.sections.find(s => s.id === props.sectionId)!);
const zone = computed(() => patched.value.masterplan!.zones.find(z => z.sectionId === props.sectionId)!);

/** A new zone starts with the wizard. Its last step is the seat editor, that you also get when you open the zone again. */
const steps = [$t('Figuur'), $t('Aantallen'), $t('Nummers'), $t('Zelf bijsturen')];
const numberStep = 2;
const editStep = 3;
const building = ref(!section.value.seatCount);
const buildKey = ref(0);
/** The steps start from here, also after going back: placing the seats can already have changed the zone and the rest of the plan */
const startPlan = shallowRef(patched.value);
const step = ref(0);
const numbering = ref(false);
const changedByHand = ref(false);
const editing = computed(() => !numbering.value && (!building.value || step.value === editStep));
const showSteps = computed(() => building.value && !numbering.value);
const wizard = useTemplateRef<InstanceType<typeof ZoneSeatsWizard>>('wizard');
const renumbering = useTemplateRef<InstanceType<typeof ZoneSeatsWizard>>('renumbering');

const title = computed(() => {
    if (numbering.value) {
        return $t('Hernummeren');
    }
    if (building.value) {
        return [$t('Kies een figuur'), $t('Hoeveel zetels?'), $t('Hoe nummer je de zetels?'), $t('Stuur zelf bij')][step.value];
    }
    return section.value.name ? $t('Zetels in {name}', { name: section.value.name }) : $t('Zetels');
});

const editDescription = $t('Klik op een zetel om het nummer of de rij aan te passen. Sleep om meerdere zetels tegelijk te kiezen.');
const description = computed(() => {
    if (numbering.value) {
        return $t('Alle zetels blijven staan en krijgen een nieuw nummer.');
    }
    if (editing.value) {
        return editDescription;
    }
    return [
        $t('Neem wat er het best op lijkt. In de laatste stap stuur je elke zetel nog zelf bij.'),
        $t('Wijkt er een rij af? Dat pas je in de laatste stap nog aan.'),
        $t('Eén zetel of rij een ander nummer geven kan in de laatste stap.'),
    ][step.value];
});

const action = computed<ViewAction>(() => {
    if (numbering.value) {
        return { type: 'action', text: $t('Nummers toepassen') };
    }
    if (!editing.value) {
        return { type: 'next' };
    }
    return { type: building.value ? 'finish' : 'action', text: $t('Klaar') };
});

const actions = computed<SecondaryViewAction[]>(() => editing.value
    ? [
            { name: $t('Hernummeren'), icon: 'ol', action: () => { numbering.value = true; } },
            ...(building.value ? [] : [{ name: $t('Opnieuw opbouwen'), icon: 'wand', action: rebuild }]),
        ]
    : []);

const summary = computed(() => (editing.value ? null : (renumbering.value ?? wizard.value)?.summary) ?? formatSeatCount(section.value.seatCount));

async function next() {
    if (numbering.value) {
        replaceSeats(renumbering.value!.result);
        changedByHand.value = true;
        numbering.value = false;
    } else if (editing.value) {
        await save();
    } else if (step.value === numberStep) {
        if (!isPlaced.value) {
            replaceSeats(wizard.value!.result);
            placedSettings.value = wizard.value!.settings;
            changedByHand.value = false;
            // Going back is what the steps are for
            undoStack.value = [];
        }
        step.value = editStep;
    } else {
        step.value++;
    }
}

/** What was chosen in the steps when the seats were placed. Without other choices, going on keeps the changes by hand. */
const placedSettings = ref<string | null>(null);
const isPlaced = computed(() => placedSettings.value !== null && placedSettings.value === wizard.value?.settings);

function goBack() {
    if (numbering.value) {
        numbering.value = false;
    } else if (step.value > 0) {
        step.value--;
    } else if (beforeRebuild.value) {
        ({ patch: patch.value, undo: undoStack.value, redo: redoStack.value, changedByHand: changedByHand.value } = beforeRebuild.value);
        beforeRebuild.value = null;
        building.value = false;
        boxKey.value++;
        scrollToMiddle();
    }
}

const undoStack = shallowRef<AutoEncoderPatchType<SeatingPlan>[]>([]);
const redoStack = shallowRef<AutoEncoderPatchType<SeatingPlan>[]>([]);
/** The seat editor has its own copy of the rows, so it starts again after an undo or the wizard */
const boxKey = ref(0);

let lastStep: string | null = null;

/** Typing a number is one step to undo, not one for every digit */
function commit(change: AutoEncoderPatchType<SeatingPlan>, step: string | null = null) {
    if (step === null || step !== lastStep) {
        undoStack.value = [...undoStack.value, patch.value];
    }
    lastStep = step;
    showProblem.value = false;
    redoStack.value = [];
    addPatch(change);
}

function restore(from: typeof undoStack, to: typeof undoStack) {
    const previous = from.value.at(-1);
    if (previous) {
        lastStep = null;
        to.value = [...to.value, patch.value];
        from.value = from.value.slice(0, -1);
        patch.value = previous;
        const { scrollLeft, scrollTop } = getSeatsBox() ?? { scrollLeft: 0, scrollTop: 0 };
        boxKey.value++;
        nextTick(() => getSeatsBox()?.scrollTo({ left: scrollLeft, top: scrollTop })).catch(console.error);
    }
}

function changeSeats(change: AutoEncoderPatchType<SeatingPlan>, step: string | null) {
    // More seats make the zone larger, not the seats smaller
    const next = zone.value.clone();
    keepSeatSize(next, section.value, patched.value.patch(change).sections.find(s => s.id === props.sectionId)!);
    commit(change.patch(SeatingPlan.patch({ masterplan: replaceZone(next) })), step);
    changedByHand.value = true;
}

/** `choose` gives the new category to the seats that were selected */
function addCategory(choose: (categoryId: string, step: string) => void) {
    const category = SeatingPlanCategory.create({ id: patched.value.getNewCategoryId() });
    const p = SeatingPlan.patch({});
    p.categories.addPut(category);
    present({
        components: [AsyncComponent(() => import('./EditSeatingPlanCategoryView.vue'), {
            seatingPlan: patched.value.patch(p),
            isNew: true,
            category,
            saveHandler: (change: AutoEncoderPatchType<SeatingPlan>) => {
                // One step to undo, together with the seats
                const step = 'category ' + category.id;
                changeSeats(p.patch(change), step);
                choose(category.id, step);
            },
        })],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

/** To go back to the seats from the first step */
const beforeRebuild = shallowRef<{ patch: AutoEncoderPatchType<SeatingPlan>; undo: AutoEncoderPatchType<SeatingPlan>[]; redo: AutoEncoderPatchType<SeatingPlan>[]; changedByHand: boolean } | null>(null);

function rebuild() {
    beforeRebuild.value = { patch: patch.value, undo: undoStack.value, redo: redoStack.value, changedByHand: changedByHand.value };
    building.value = true;
    changedByHand.value = false;
    step.value = 0;
    placedSettings.value = null;
    startPlan.value = patched.value;
    buildKey.value++;
}

const undo = () => restore(undoStack, redoStack);
const redo = () => restore(redoStack, undoStack);

function onKeyDown(event: KeyboardEvent) {
    if (!editing.value || !isFocused.value || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z' || document.querySelector('.centered-message')) {
        return;
    }
    event.preventDefault();
    if (event.shiftKey) {
        redo();
    } else {
        undo();
    }
}
onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));

function replaceZone(next: SeatingMasterplanZone) {
    const { zones, elements } = patched.value.masterplan!;
    return SeatingMasterplan.create({ zones: zones.map(z => z.sectionId === next.sectionId ? next : z), elements });
}

function replaceSeats(result: { section: SeatingPlanSection; masterplan: SeatingMasterplan }) {
    const p = SeatingPlan.patch({ masterplan: result.masterplan });
    p.sections.addPatch(SeatingPlanSection.patch({ id: props.sectionId, rows: result.section.rows as any }));
    commit(p);
    boxKey.value++;
    scrollToMiddle();
}

/** The numbers are readable here, also when the seats are small on the plan */
const enlarged = computed(() => {
    const masterplan = scaleMasterplan(patched.value.masterplan!, getNormalScale(section.value, zone.value));
    return { seatingPlan: patched.value.patch({ masterplan }), zone: masterplan.zones.find(z => z.sectionId === props.sectionId)! };
});

const zoneWidth = computed(() => {
    const { left, right } = getZoneExtent(enlarged.value.zone);
    return right - left;
});

function getSeatsBox() {
    return document.querySelector('.edit-zone-seats-view .seating-plan-section');
}

function scrollToMiddle() {
    // The box first measures how much room there is
    setTimeout(() => {
        const box = getSeatsBox();
        if (box) {
            box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
            box.scrollTop = Math.max(0, Math.min(60, box.scrollHeight - box.clientHeight));
        }
    }, 50);
}
onMounted(scrollToMiddle);

/** Such as a number that is used twice in the same row */
const problem = computed(() => editing.value ? getZoneProblem(section.value, patched.value) : null);
const showProblem = ref(false);

async function save() {
    if (problem.value) {
        showProblem.value = true;
        return;
    }
    if (hasChanges.value) {
        if (!await confirmMovedSeats()) {
            return;
        }
        props.saveHandler(patch.value);
    }
    await pop({ force: true });
}

async function confirmMovedSeats() {
    const moved = findMovedSeats(props.soldSeats, {
        section: props.seatingPlan.sections.find(s => s.id === props.sectionId)!,
        zone: props.seatingPlan.masterplan!.zones.find(z => z.sectionId === props.sectionId)!,
    }, { section: section.value, zone: zone.value });
    return !moved.length || await CenteredMessage.confirm({
        title: $t('Verkochte zetels veranderen?'),
        description: $t('Op deze tickets staat straks een zetel die ergens anders staat of niet meer bestaat: {seats}', { seats: describeSeats(patched.value, moved) }),
        confirmText: $t('Toch veranderen'),
    });
}

async function shouldNavigateAway() {
    return (!hasChanges.value && !(building.value && step.value > 0)) || await CenteredMessage.confirm({ title: $t('%A0'), confirmText: $t('%4X') });
}

defineExpose({ shouldNavigateAway });
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.edit-zone-seats-view {
    // Wider for a wide zone, so you see all its seats at once
    --st-popup-width: clamp(940px, calc(var(--zone-width, 0px) + 200px), max(940px, min(1400px, 100vw - 80px)));
    transition: --st-popup-width 0.25s;

    position: relative;

    // Every step has the same height, so the popup does not jump
    .st-view > main {
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        min-height: 620px;
        // Some room below the steps in the navigation bar
        padding-top: 64px;
    }

    .problem {
        font-size: 14px;
        font-weight: $font-weight-medium;
        @include color-on-background($color-error);
    }

    // In the navigation bar, between its buttons
    > .progress {
        position: absolute;
        top: var(--st-safe-area-top, 0px);
        left: 0;
        right: 0;
        z-index: 1;
        height: 44px;
        pointer-events: none;

        // The icon of a finished step is higher, so the steps would move down before one is finished
        .titles {
            min-height: 34px;
        }

        button {
            pointer-events: auto;
        }
    }

    .zone-seats-wizard, .edit-seating-plan-section-box {
        display: flex;
        flex-direction: column;
        flex: 1 0 440px;
    }

    .seating-plan-section {
        flex: 1 1 0;
        min-height: 0;
        overflow: auto;

        .padding-box {
            width: max-content;
            min-width: 100%;
            min-height: 100%;
            box-sizing: border-box;
            padding: 20px 70px;
        }
    }
}
</style>
