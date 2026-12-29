<template>
    <SaveView :title="title" :actions="actions" :disabled="!hasChanges && !isNew" class="edit-seating-plan-view" :loading="saving" :deleting="deleting" @save="save" v-on="!isNew && deleteHandler ? { delete: deleteMe } : {}">
        <h1>
            {{ title }}
        </h1>
        <STErrorsDefault :error-box="errors.errorBox" />

        <p v-if="$isMobile" class="warning-box">
            {{ $t('%UX') }}
        </p>

        <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%Uf`)">
            <input ref="firstInput" v-model="name" class="input" type="text" :placeholder="$t(`%Ug`)" autocomplete="off" enterkeyhint="next">
        </STInputBox>

        <STList>
            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="requireOptimalReservation" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%UY') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%UZ') }}
                </p>
            </STListItem>
        </STList>

        <SeatingPlanProductsBox v-if="linkProducts" :seating-plan-id="seatingPlan.id" :webshop="patchedWebshop" :original-webshop="webshop" @patch:webshop="addWebshopPatch($event)" />

        <template v-if="canUseMasterplan">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Plattegrond') }}
            </STTitle>
            <p>{{ $t('Teken je zaal met het podium en de zones op hun plaats. Bestellers zien waar ze zitten en zoomen in op de zone die ze willen.') }}</p>
            <STMessageBox v-if="unplaced.length" variant="warning" data-testid="unplaced-warning">
                {{ $t('Niet alle zones staan op de plattegrond. Bestellers zien voorlopig de gewone lijst met zones.') }}
            </STMessageBox>
            <STList>
                <STListItem :selectable="!isSmallScreen" :element-name="isSmallScreen ? 'div' : 'button'" data-testid="open-masterplan-button" @click="openMasterplan(null)">
                    <template #left>
                        <STIcon name="map" />
                    </template>
                    <STListItemTitle :title="patchedSeatingPlan.masterplan ? $t('Plattegrond bewerken') : $t('Zaal tekenen op een plattegrond')" />
                    <STSecondaryText v-if="isSmallScreen" :label="$t('Hiervoor heb je een computer of een grotere tablet nodig.')" />
                    <template #right>
                        <STListItemArrow />
                    </template>
                </STListItem>
                <template v-if="patchedSeatingPlan.masterplan">
                    <STListItem v-for="section of patchedSeatingPlan.sections" :key="section.id" :selectable="!isSmallScreen" :element-name="isSmallScreen ? 'div' : 'button'" data-testid="open-zone-button" @click="openMasterplan(section.id)">
                        <template #left>
                            <STIcon name="seat" />
                        </template>
                        <STListItemTitle :title="section.name || $t('Zone zonder naam')" />
                        <STSecondaryText :label="unplaced.includes(section) ? $t('Nog niet op de plattegrond') : (section.seatCount ? formatSeatCount(section.seatCount) : $t('Nog geen zetels'))" />
                    </STListItem>
                </template>
            </STList>
        </template>

        <hr>
        <h2>{{ $t('%Ua') }}</h2>
        <p>{{ $t('%Ub') }}</p>
        <STList>
            <STListItem v-for="category in patchedSeatingPlan.categories" :key="category.id" :selectable="true" element-name="button" @click="editCategory(category)">
                <template #left>
                    <span class="icon dot gray custom-color" :style="{'--color': patchedSeatingPlan.getCategoryColor(category.id)}" />
                </template>
                <h3 class="style-title-list">
                    {{ category.name || $t('%CL') }}
                </h3>
                <p v-if="canUseMasterplan && category.price" class="style-description-small">
                    {{ formatPriceChange(category.price) }}
                </p>
            </STListItem>
            <STListItem :selectable="true" element-name="button" @click="addCategory">
                <template #left>
                    <span class="icon add gray" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%LN') }}
                </h3>
            </STListItem>
        </STList>

        <template v-if="patchedSeatingPlan.masterplan && patchedSeatingPlan.accessibility.length">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Toegankelijkheid') }}
            </STTitle>
            <p>{{ $t('Wie zo\'n plaats kiest, krijgt één keer deze uitleg en kan dan doorgaan of annuleren.') }}</p>
            <STInputBox v-for="marking of patchedSeatingPlan.accessibility" :key="marking" :title="getSeatMarkingName(marking)" error-fields="accessibility" :error-box="errors.errorBox" class="max">
                <STTextarea :model-value="getAccessibilityPolicy(patchedSeatingPlan, marking)" :label="getSeatMarkingName(marking)" size="small" :placeholder="getDefaultAccessibilityPolicy(marking)" :data-testid="'accessibility-policy-' + marking" @update:model-value="setPolicy(marking, $event ?? '')" />
            </STInputBox>
        </template>

        <template v-if="canUseMasterplan && !patchedSeatingPlan.masterplan && isNew">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Of zonder plattegrond') }}
            </STTitle>
            <p>{{ $t('Dan zien bestellers de rijen gewoon onder elkaar.') }}</p>
        </template>

        <div v-for="section of patchedSeatingPlan.masterplan ? [] : patchedSeatingPlan.sections" :key="section.id" class="container">
            <hr>
            <h2 v-if="patchedSeatingPlan.sections.length > 1" class="style-with-button">
                <div>{{ section.name||'Zone' }}</div>
                <div>
                    <button type="button" class="button icon trash" @click="deleteSection(section)" />
                </div>
            </h2>

            <STInputBox v-if="patchedSeatingPlan.sections.length > 1" :error-box="errors.errorBox" :error-fields="'sections['+section.id+'].name'" :title="$t(`%1Os`)">
                <input :value="section.name" class="input" type="text" :placeholder="$t(`%Uh`)" autocomplete="off" enterkeyhint="next" @input="setSectionName(section, ($event as any).target.value)">
            </STInputBox>

            <EditSeatingPlanSectionBox :seating-plan="patchedSeatingPlan" :seating-plan-section="section" :validator="errors.validator" @patch="addPatch($event)" />
        </div>

        <hr v-if="!patchedSeatingPlan.masterplan">
        <p v-if="!patchedSeatingPlan.masterplan">
            <button class="button text" type="button" @click="addSection">
                <span class="icon add" />
                <span>{{ $t('%Uc') }}</span>
            </button>
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { VersionBox } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import type { SecondaryViewAction } from '@stamhoofd/components/navigation/viewActions.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useDeviceWidth } from '@stamhoofd/components/hooks/useDeviceWidth.ts';
import { getAccessibilityPolicy, getDefaultAccessibilityPolicy } from '@stamhoofd/components/helpers/useConfirmAccessibleSeats.ts';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { getSeatMarkingName } from '@stamhoofd/components/views/masterplan/masterplanIcons.ts';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STTextarea from '@stamhoofd/ui/inputs/STTextarea.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import { PrivateWebshop, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSection, SeatMarkings, Version, WebshopMetaData } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { computed, ref } from 'vue';

import { createMasterplan, seatingMasterplanFeatureFlag } from './createSeatingPlan';
import EditSeatingPlanSectionBox from './EditSeatingPlanSectionBox.vue';
import SeatingPlanProductsBox from './SeatingPlanProductsBox.vue';
import { addStageRow } from './generateSeats.ts';
import { findMasterplanProblem, formatSeatCount } from './validateMasterplan.ts';

const props = defineProps<{
    isNew: boolean;
    seatingPlan: SeatingPlan;
    webshop: PrivateWebshop;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => void | Promise<void>;
    // Only pass this when the seating plan can be deleted immediately
    deleteHandler?: () => Promise<void>;
    // Choose which products use this seating plan. Not while editing a product, which has its own unsaved changes.
    linkProducts?: boolean;
}>();

const errors = useErrors();
const present = usePresent();
const pop = usePop();

const saving = ref(false);
const deleting = ref(false);

const { patch: patchWebshop, patched: patchedWebshop, addPatch: addWebshopPatch, hasChanges: hasWebshopChanges } = usePatch(props.webshop);
const { patch: patchSeatingPlan, patched: patchedSeatingPlan, addPatch, hasChanges: hasSeatingPlanChanges } = usePatch(props.seatingPlan);
const hasChanges = computed(() => hasWebshopChanges.value || hasSeatingPlanChanges.value);

const getFeatureFlag = useFeatureFlag();
/** A plan that already has a masterplan can always be changed, also when the feature is turned off later */
const canUseMasterplan = computed(() => getFeatureFlag(seatingMasterplanFeatureFlag) || !!patchedSeatingPlan.value.masterplan || !!props.seatingPlan.masterplan);

const title = props.isNew ? (canUseMasterplan.value ? $t('Nieuw zaalplan') : $t('%a6u')) : $t('%a2B');

const name = computed({
    get: () => patchedSeatingPlan.value.name,
    set: (value: string) => addPatch(SeatingPlan.patch({ name: value })),
});

const requireOptimalReservation = computed({
    get: () => patchedSeatingPlan.value.requireOptimalReservation,
    set: (value: boolean) => addPatch(SeatingPlan.patch({ requireOptimalReservation: value })),
});

function setPolicy(marking: SeatMarkings, policy: string) {
    addPatch(SeatingPlan.patch(marking === SeatMarkings.DisabledPerson ? { wheelchairPolicy: policy } : { limitedMobilityPolicy: policy }));
}

function setSectionName(section: SeatingPlanSection, value: string) {
    const p = SeatingPlan.patch({});
    p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, name: value }));
    addPatch(p);
}

async function save() {
    if (saving.value || deleting.value) {
        return;
    }

    const isValid = await errors.validator.validate();
    if (!isValid) {
        return;
    }

    if (name.value.length < 2) {
        errors.errorBox = new ErrorBox(
            new SimpleError({
                code: 'invalid_field',
                message: $t('%a5D'),
                field: 'name',
            }),
        );
        return;
    }

    if (patchedSeatingPlan.value.sections.length > 1) {
        // Check unique names and non empty
        for (const section of patchedSeatingPlan.value.sections) {
            if (section.name.length < 1) {
                errors.errorBox = new ErrorBox(
                    new SimpleError({
                        code: 'invalid_field',
                        message: $t('%a87'),
                        field: 'sections[' + section.id + '].name',
                    }),
                );
                return;
            }
            // Blocks with the same name are one part of the hall on the masterplan
            if (!patchedSeatingPlan.value.masterplan && patchedSeatingPlan.value.sections.filter(s => s.name === section.name).length > 1) {
                errors.errorBox = new ErrorBox(
                    new SimpleError({
                        code: 'invalid_field',
                        message: $t('%a6B'),
                        field: 'sections[' + section.id + '].name',
                    }),
                );
                return;
            }
        }
    }

    // Without a masterplan the seats are in this view, which marks the wrong ones
    const problem = patchedSeatingPlan.value.masterplan ? findMasterplanProblem(patchedSeatingPlan.value, patchedSeatingPlan.value.sections.map(s => s.id)) : null;
    if (problem) {
        const zone = patchedSeatingPlan.value.sections.find(s => s.id === problem.sectionId)!.name;
        errors.errorBox = new ErrorBox(new SimpleError({ code: 'invalid_field', message: 'Invalid zone', human: zone ? zone + ': ' + problem.message : problem.message }));
        return;
    }

    saving.value = true;
    const meta = WebshopMetaData.patch({});
    meta.seatingPlans.addPatch(patchSeatingPlan.value);

    try {
        // Not added to the state of this view: the seating plan can still change when saving fails
        await props.saveHandler(patchWebshop.value.patch(PrivateWebshop.patch({ meta })));
        pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

async function deleteMe() {
    if (saving.value || deleting.value || !props.deleteHandler) {
        return;
    }

    if (props.webshop.products.some(p => p.seatingPlanId === props.seatingPlan.id)) {
        new Toast($t('%aX1'), 'error red').show();
        return;
    }

    if (!await CenteredMessage.confirm({
        title: props.seatingPlan.name ? $t('%Zn2', { name: props.seatingPlan.name }) : $t('Dit zaalplan verwijderen?'),
        confirmText: $t('%55'),
        description: $t('%aXm'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    deleting.value = true;
    try {
        await props.deleteHandler();
        pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    deleting.value = false;
}

function addSection() {
    const section = SeatingPlanSection.create({
        rows: [
            SeatingPlanRow.create({
                label: 'A',
            }),
        ],
    });
    const patch = SeatingPlan.patch({});
    patch.sections.addPut(section);
    addPatch(patch);
}

async function deleteSection(section: SeatingPlanSection) {
    if (!(await CenteredMessage.confirm({
        title: section.name ? $t('%Zn2', { name: section.name }) : $t('Deze zone verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%Zn7'),
        availabilityDelay: 2_000,
    }))) {
        return;
    }

    const patch = SeatingPlan.patch({});
    patch.sections.addDelete(section.id);
    addPatch(patch);
}

/** Zones with seats that have no place on the masterplan yet */
const unplaced = computed(() => {
    const { masterplan, sections } = patchedSeatingPlan.value;
    return masterplan ? sections.filter(s => s.seatCount > 0 && !masterplan.zones.some(z => z.sectionId === s.id)) : [];
});

const deviceWidth = useDeviceWidth();
/** The panels of the builder leave no room for the plan */
const isSmallScreen = computed(() => deviceWidth.value < 900);

async function removeMasterplan() {
    if (await CenteredMessage.confirm({
        title: $t('De plattegrond verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('Je zones en zetels blijven bestaan. Hun plaats in de zaal, de figuren en de labels ben je kwijt.'),
    })) {
        const { masterplan, sections } = patchedSeatingPlan.value;
        const stage = masterplan!.elements.find(e => e.landmark && e.label)?.label;
        const p = SeatingPlan.patch({ masterplan: null });
        for (const section of sections) {
            const isPlaced = section.seatCount && masterplan!.zones.some(z => z.sectionId === section.id);
            const rows = stage && isPlaced ? addStageRow(section, stage) : section.rows.map(r => r.clone());
            // Seats for limited mobility only exist with a masterplan
            rows.forEach(r => r.seats.forEach(s => s.markings = s.markings.filter(m => m !== SeatMarkings.LimitedMobility)));
            p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, rows: rows as any }));
        }
        addPatch(p);
    }
}

function openMasterplan(selectedSectionId: string | null) {
    if (isSmallScreen.value) {
        return;
    }
    const start = patchedSeatingPlan.value.masterplan ? SeatingPlan.patch({}) : createMasterplan(patchedSeatingPlan.value, props.isNew);
    present({
        components: [
            AsyncComponent(() => import('./SeatingMasterplanEditor.vue'), {
                seatingPlan: patchedSeatingPlan.value.patch(start),
                selectedSectionId,
                soldSeats: Object.fromEntries(patchedSeatingPlan.value.sections.map(s => [s.id, props.webshop.products
                    .filter(p => p.seatingPlanId === props.seatingPlan.id)
                    .flatMap(p => p.reservedSeats.filter(r => r.section === s.id))])),
                saveHandler: (p: AutoEncoderPatchType<SeatingPlan>) => {
                    addPatch(start);
                    addPatch(p);
                },
            }),
        ],
        // Fills the screen. A cover would open below the popup of the seating plan.
        modalDisplayStyle: 'popup',
        modalCssStyle: '--popup-padding-top-outside: 0px; --popup-padding-bottom-outside: 0px;',
    }).catch(reportCaughtException('browser.navigation.present'));
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

const downloadingSettings = ref(false);

const actions = computed<SecondaryViewAction[]>(() => [
    { name: $t('%Ud'), icon: 'download', loading: downloadingSettings.value, enabled: !props.isNew, action: downloadSettings },
    ...(canUseMasterplan.value ? [{ name: $t('Plattegrond verwijderen'), icon: 'trash', enabled: !!patchedSeatingPlan.value.masterplan, action: removeMasterplan }] : []),
]);

async function downloadSettings() {
    if (downloadingSettings.value) {
        return;
    }
    downloadingSettings.value = true;

    try {
        const versionBox = new VersionBox(patchedSeatingPlan.value);

        // Create a clean JSON file
        const string = JSON.stringify(versionBox.encode({ version: Version }), null, 2);

        // Create a blob
        const blob = new Blob([string], { type: 'application/json' });

        // Zip the file
        const JSZip = (await import(/* webpackChunkName: "jszip" */ 'jszip')).default;
        const zip = new JSZip();
        zip.file('plan.json', blob);
        const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        await AppManager.shared.downloadFile(zipBlob, Formatter.fileSlug(patchedSeatingPlan.value.name) + '.plan');
    } catch (e) {
        reportBrowserException('browser.dashboard.edit_seating_plan_view', e);
        console.error(e);
        new Toast($t('%a0b'), 'error red').show();
    } finally {
        downloadingSettings.value = false;
    }
}

// Undoing a change to the seats can bring back the id of a category that was deleted in the meantime
const knownCategoryIds = new Set(props.seatingPlan.categories.map(c => c.id));

function addCategory() {
    const category = SeatingPlanCategory.create({
        id: patchedSeatingPlan.value.getNewCategoryId(knownCategoryIds),
        // With a masterplan the name is empty, because it is the first thing to type
        name: canUseMasterplan.value ? '' : $t('%CL'),
    });
    const patch = SeatingPlan.patch({});
    patch.categories.addPut(category);

    present({
        components: [
            AsyncComponent(() => import('./EditSeatingPlanCategoryView.vue'), {
                seatingPlan: patchedSeatingPlan.value.patch(patch),
                isNew: true,
                category,
                saveHandler: (p: AutoEncoderPatchType<SeatingPlan>) => {
                    knownCategoryIds.add(category.id);
                    addPatch(patch.patch(p));
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function editCategory(category: SeatingPlanCategory) {
    present({
        components: [
            AsyncComponent(() => import('./EditSeatingPlanCategoryView.vue'), {
                seatingPlan: patchedSeatingPlan.value,
                isNew: false,
                category,
                saveHandler: (p: AutoEncoderPatchType<SeatingPlan>) => {
                    addPatch(p);
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

defineExpose({
    shouldNavigateAway,
});
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.edit-seating-plan-view {
    --st-popup-width: 1200px;

    .icon.dot.custom-color {
        @include color-on-background(var(--color));
    }
}
</style>
