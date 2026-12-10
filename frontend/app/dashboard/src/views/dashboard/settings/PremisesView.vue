<template>
    <SaveView :loading="saving" :title="title" :disabled="!hasSomeChanges" @save="save">
        <h1>
            {{ title }}
        </h1>
        <p class="style-description-block">
            {{ isReview ? 'Kijk alle lokalen na. Klik op een lokaal om deze te bewerken. De lokalen die je hier registreert zijn verzekerd via de brandpolis van KSA' : 'De lokalen die je hier registreert zijn verzekerd via de brandpolis van KSA' }}
        </p>

        <div v-if="isReview" class="container">
            <ReviewCheckbox :data="reviewCheckboxData" />
            <hr>
        </div>

        <STErrorsDefault :error-box="errorBox" />

        <p v-for="warning of premiseLimitationWarnings" :key="warning.id" class="warning-box">
            {{ warning.message }}
        </p>

        <template v-if="!draggablePremises.length">
            <p class="info-box">
                {{ $t('%OT') }}
            </p>
        </template>

        <STList v-model="draggablePremises" :draggable="true">
            <template #item="{item: premise}">
                <PremiseRow :premise="premise" @click="editPremise(premise)" />
            </template>
        </STList>

        <p>
            <button class="button text" type="button" @click="addPremise">
                <span class="icon add" />
                <span>{{ $t('%5z') }}</span>
            </button>
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useCountry } from '@stamhoofd/components/hooks/useCountry.ts';
import { useDraggableArray } from '@stamhoofd/components/hooks/useDraggableArray.ts';
import { usePatchArray } from '@stamhoofd/components/hooks/usePatchArray.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { usePatchOrganization } from '@stamhoofd/components/organizations/usePatchOrganization';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import ReviewCheckbox from '@stamhoofd/components/ReviewCheckbox.vue';
import { useReview } from '@stamhoofd/components/useReview.ts';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { PlatformPremiseType } from '@stamhoofd/structures';
import { Organization, OrganizationPrivateMetaData, Premise, SetupStepType } from '@stamhoofd/structures';
import { computed, ref } from 'vue';
import PremiseRow from './PremiseRow.vue';

type PremiseLimitationWarning = { id: string; message: string };

const props = defineProps<{ isReview?: boolean }>();
const errorBox: ErrorBox | null = null;
const errors = useErrors();
const saving = ref(false);

const platform$ = usePlatform();
const organizationManager$ = useOrganizationManager();
const patchOrganization = usePatchOrganization();
const { reviewCheckboxData, hasChanges: hasReviewChanges, overrideIsDone, save: saveReview } = useReview(SetupStepType.Premises);
const pop = usePop();
const originalPremises = computed(() => organizationManager$.value.organization.privateMeta?.premises ?? []);
const { patched: premises, patch, addArrayPatch, hasChanges } = usePatchArray(originalPremises);

const title = 'Lokalen';
const hasSomeChanges = computed(() => {
    if (props.isReview) {
        return hasChanges.value || hasReviewChanges.value;
    }
    return hasChanges.value;
});

const draggablePremises = useDraggableArray(() => premises.value, addArrayPatch);

const present = usePresent();
const country = useCountry();
const premiseLimitationWarnings = ref<PremiseLimitationWarning[]>([]);
let premiseTypeCount: Map<string, { type: PlatformPremiseType; count: number }> = new Map();

async function addPremise() {
    const arr: PatchableArrayAutoEncoder<Premise> = new PatchableArray();

    const premise = Premise.createDefault(country.value);

    arr.addPut(premise);

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./PremiseView.vue'), {
                premise,
                isNew: true,
                premiseTypeCount,
                saveHandler: (patch: AutoEncoderPatchType<Premise>) => {
                    patch.id = premise.id;
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                    updatePremiseLimitationWarnings();
                },
            }),
        ],
    });
}

async function editPremise(premise: Premise) {
    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./PremiseView.vue'), {
                premise,
                isNew: false,
                premiseTypeCount,
                saveHandler: (patch: AutoEncoderPatchType<Premise>) => {
                    const arr: PatchableArrayAutoEncoder<Premise> = new PatchableArray();
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                    updatePremiseLimitationWarnings();
                },
                deleteHandler: () => {
                    const arr: PatchableArrayAutoEncoder<Premise> = new PatchableArray();
                    arr.addDelete(premise.id);
                    addArrayPatch(arr);
                    updatePremiseLimitationWarnings();
                },
            }),
        ],
    });
}

function updatePremiseLimitationWarnings() {
    premiseTypeCount = new Map(platform$.value.config.premiseTypes.map(type => [type.id, { type, count: 0 }]));

    const allPremiseTypesIds = premises.value.flatMap(premise => premise.premiseTypeIds) ?? [];

    for (const premiseTypeId of allPremiseTypesIds) {
        const typeCount = premiseTypeCount.get(premiseTypeId);
        if (typeCount) {
            typeCount.count = typeCount.count + 1;
        }
    }

    const warnings: PremiseLimitationWarning[] = [];

    for (const { type, count } of premiseTypeCount.values()) {
        const { min, max, name, id } = type;

        if (max !== null && count > max) {
            const countDiff = count - max;
            const message = `Verwijder ${countDiff} ${countDiff === 1 ? 'lokaal' : 'lokalen'} van soort "${name}".`;
            warnings.push({ id, message });
        } else if (min !== null && count < min) {
            const countDiff = min - count;
            const message = `Voeg ${countDiff} ${countDiff === 1 ? 'lokaal' : 'lokalen'} van soort "${name}" toe.`;
            warnings.push({ id, message });
        }
    }

    premiseLimitationWarnings.value = warnings;
    overrideIsDone.value = warnings.length === 0;
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;

    try {
        if (hasChanges.value) {
            await patchOrganization(Organization.patch({
                privateMeta: OrganizationPrivateMetaData.patch({
                    premises: patch.value as any,
                }),
            }), { cancelOnUnmount: false });
        }

        if (hasReviewChanges.value) {
            await saveReview();
        }

        new Toast('De wijzigingen zijn opgeslagen', 'success green').show();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

const shouldNavigateAway = async () => {
    if (!hasSomeChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

defineExpose({
    shouldNavigateAway,
});

updatePremiseLimitationWarnings();
</script>
