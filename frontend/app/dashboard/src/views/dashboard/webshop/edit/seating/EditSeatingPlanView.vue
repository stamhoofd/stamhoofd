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

        <hr>
        <h2>{{ $t('%Ua') }}</h2>
        <p>{{ $t('%Ub') }}</p>
        <STList>
            <STListItem v-for="category in patchedSeatingPlan.categories" :key="category.id" :selectable="true" element-name="button" @click="editCategory(category)">
                <template #left>
                    <span class="icon dot gray custom-color" :style="{'--color': patchedSeatingPlan.getCategoryColor(category.id)}" />
                </template>
                <h3 class="style-title-list">
                    {{ category.name }}
                </h3>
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

        <div v-for="section of patchedSeatingPlan.sections" :key="section.id" class="container">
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

        <hr>
        <p>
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
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import { PrivateWebshop, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSection, Version, WebshopMetaData } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { computed, ref } from 'vue';

import EditSeatingPlanSectionBox from './EditSeatingPlanSectionBox.vue';
import SeatingPlanProductsBox from './SeatingPlanProductsBox.vue';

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

const title = props.isNew ? $t('%a6u') : $t('%a2B');

const name = computed({
    get: () => patchedSeatingPlan.value.name,
    set: (value: string) => addPatch(SeatingPlan.patch({ name: value })),
});

const requireOptimalReservation = computed({
    get: () => patchedSeatingPlan.value.requireOptimalReservation,
    set: (value: boolean) => addPatch(SeatingPlan.patch({ requireOptimalReservation: value })),
});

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
            if (patchedSeatingPlan.value.sections.filter(s => s.name === section.name).length > 1) {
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
        new Toast($t('Dit zaalplan wordt nog gebruikt door een ticket. Ontkoppel eerst alle tickets en sla op.'), 'error red').show();
        return;
    }

    if (!await CenteredMessage.confirm({
        title: props.seatingPlan.name ? $t('%Zn2', { name: props.seatingPlan.name }) : $t('Dit zaalplan verwijderen?'),
        confirmText: $t('%55'),
        description: $t('Het zaalplan wordt meteen verwijderd. Je kan dit niet ongedaan maken.'),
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
        name: $t('%CL'),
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
