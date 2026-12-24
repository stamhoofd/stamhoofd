<template>
    <STInputBox v-if="canEditPeppol" class="max">
        <STList>
            <CheckboxListItem
                v-model="hasCustomPeppolEndpointId"
                :label="$t('%ZcR')"
                :description="!hasCustomPeppolEndpointId && hasVATNumber && company.peppolEndpointId
                    ? $t('%Zch', {peppolId: company.peppolEndpointId.fullId })
                    : (hasVATNumber
                        ? $t('%Zg3')
                        : '')"
            >
                <div class="option">
                    <div v-if="hasCustomPeppolEndpointId" class="split-inputs">
                        <STInputBox :title="$t('%1LP')">
                            <Dropdown v-model="peppolScheme">
                                <option v-for="scheme in peppolSchemes" :key="scheme" :value="scheme">
                                    {{ PeppolSchemeHelper.getLongName(scheme) }} ({{ scheme }})
                                </option>
                            </Dropdown>
                        </STInputBox>
                        <STInputBox :title="$t('%cH')" error-fields="customPeppolEndpointId" :error-box="errorBox">
                            <input v-model="peppolId" class="input" type="text" :placeholder="$t('%ZcV')">
                        </STInputBox>
                    </div>

                    <p v-if="hasCustomPeppolEndpointId && props.company.customPeppolEndpointId?.entityName" class="style-description-small">
                        {{ $t('%Zco', {entityName: props.company.customPeppolEndpointId.entityName}) }}
                    </p>
                </div>
            </CheckboxListItem>
        </STList>
    </STInputBox>
</template>

<script setup lang="ts">
import type { ErrorBox } from '#errors/ErrorBox.ts';
import { useContext } from '#hooks/useContext.ts';
import { useEmitPatch } from '#hooks/useEmitPatch.ts';
import CheckboxListItem from '#inputs/CheckboxListItem.vue';
import Dropdown from '#inputs/Dropdown.vue';
import type { Company } from '@stamhoofd/structures';
import { PeppolEndointId, PeppolScheme, PeppolSchemeHelper } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { computed } from 'vue';

// PEPPOL schemes (ISO 6523 ICD codes) we currently support for a custom endpoint id.
const peppolSchemes = Object.values(PeppolScheme);

const props = defineProps<{
    company: Company;
    errorBox: ErrorBox | null;
}>();

const emit = defineEmits(['patch:company']);
const { addPatch } = useEmitPatch<Company>(props, emit, 'company');

// The VAT number of a Belgian company is only filled in when it is saved
const hasVATNumber = computed(() => props.company.VATNumber !== null || (props.company.address?.country === Country.Belgium && !!props.company.companyNumber));

const context = useContext();
// A custom PEPPOL endpoint id may only be set by full platform admins for now.
const canEditPeppol = computed(() => hasCustomPeppolEndpointId.value || (STAMHOOFD.userMode === 'organization' && (!!props.company.companyNumber || !!context.value?.auth?.hasPlatformFullAccess())));

const hasCustomPeppolEndpointId = computed({
    get: () => props.company.customPeppolEndpointId !== null,
    set: (value: boolean) => {
        if (value === (props.company.customPeppolEndpointId !== null)) {
            return;
        }

        addPatch({
            customPeppolEndpointId: value
                ? (props.company.peppolEndpointId ?? PeppolEndointId.create({ schemeID: PeppolScheme.KBO, id: '' }))
                : null,
        });
    },
});

const peppolScheme = computed({
    get: () => props.company.customPeppolEndpointId?.schemeID ?? PeppolScheme.KBO,
    set: (schemeID: string) => {
        addPatch({
            customPeppolEndpointId: PeppolEndointId.create({
                schemeID,
                id: props.company.customPeppolEndpointId?.id ?? '',
            }),
        });
    },
});

const peppolId = computed({
    get: () => props.company.customPeppolEndpointId?.id ?? '',
    set: (id: string) => {
        addPatch({
            customPeppolEndpointId: PeppolEndointId.create({
                schemeID: props.company.customPeppolEndpointId?.schemeID ?? PeppolScheme.KBO,
                id,
            }),
        });
    },
});
</script>
