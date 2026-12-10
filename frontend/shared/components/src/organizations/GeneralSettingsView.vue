<template>
    <SaveView :loading="saving" :disabled="!hasSomeChanges" :title="$t(`%Lb`)" @save="save">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <div v-if="isReview" class="container">
            <ReviewCheckbox :data="reviewCheckboxData" />
        </div>

        <div class="split-inputs">
            <div>
                <STInputBox :title="$t('%8D')" error-fields="name" :error-box="errors.errorBox">
                    <input id="organization-name" ref="firstInput" v-model="name" class="input" type="text" :placeholder="$t('%8C')" autocomplete="organization" :disabled="!canEditOrganizationName">
                </STInputBox>
                <p v-if="!canEditOrganizationName" class="style-description-small">
                    {{ $t('%Zzx') }}
                </p>

                <AddressInput v-model="address" :title="$t('%8a')" :validator="errors.validator" :link-country-to-locale="true" :optional-except-city="STAMHOOFD.userMode !== 'platform'" />
            </div>

            <div>
                <STInputBox v-if="STAMHOOFD.userMode === 'platform'" :title="$t('%1O1')" error-fields="uri" :error-box="errors.errorBox">
                    <input id="organization-uri" :value="uri" class="input" type="text" disabled>
                </STInputBox>

                <UrlInput v-model="website" :title="$t('%5I')" :placeholder="$t('%2n')" :validator="errors.validator" :required="false" />

                <p class="style-description-small">
                    {{ $t('%8b') }}
                </p>
            </div>
        </div>

        <template v-if="canEditLanguage">
            <STInputBox :title="$t('%14T')" error-fields="language" :error-box="errors.errorBox">
                <Dropdown v-model="language">
                    <option :value="null">
                        {{ $t('%Zno') }}
                    </option>
                    <option v-for="l in availableLanguages" :key="l" :value="l">
                        {{ LanguageHelper.getNativeName(l) }}
                    </option>
                </Dropdown>
            </STInputBox>
            <p class="style-description-small">
                {{ $t('%Znp') }}
            </p>
        </template>

        <hr>
        <h2>{{ $t('%1Ke') }}</h2>
        <p>{{ $t('%gC') }}</p>

        <p v-if="draggableCompanies.length === 0" class="info-box">
            {{ $t('%gD') }}
        </p>

        <STList v-else v-model="draggableCompanies" :draggable="true">
            <template #item="{item: company, index}">
                <CompanyRow :selectable="true" :company="company" :is-default="index === 0 && draggableCompanies.length > 1" @click="editCompany(company)">
                    <template #right>
                        <span class="button icon drag gray" @click.stop @contextmenu.stop />
                        <span class="icon arrow-right-small gray" />
                    </template>
                </CompanyRow>
            </template>
        </STList>

        <p class="style-button-bar">
            <button class="button text" type="button" @click="addCompany">
                <span class="icon add" />
                <span>{{ $t('%SN') }}</span>
            </button>
        </p>

        <div v-for="category of recordCategories" :key="category.id" class="container">
            <hr>
            <FillRecordCategoryBox :category="category" :value="patched" :validator="errors.validator" :level="2" :all-optional="false" :force-mark-reviewed="true" @patch="patchAnswers" />
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useDraggableArray } from '#hooks/useDraggableArray.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import AddressInput from '#inputs/AddressInput.vue';
import Dropdown from '#inputs/Dropdown.vue';
import STInputBox from '#inputs/STInputBox.vue';
import UrlInput from '#inputs/UrlInput.vue';
import SaveView from '#navigation/SaveView.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import FillRecordCategoryBox from '#records/components/FillRecordCategoryBox.vue';
import { useReview } from '#useReview.ts';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { usePop, usePresent } from '@stamhoofd/browser-navigation';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { PatchAnswers } from '@stamhoofd/structures';
import { Company, LanguageHelper, OrganizationMetaData, OrganizationPrivateMetaData, SetupStepType } from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import { computed, ref, watch } from 'vue';
import ReviewCheckbox from '../ReviewCheckbox.vue';

import CompanyRow from '../companies/CompanyRow.vue';
import { usePatchOrganization } from './usePatchOrganization';

const props = defineProps<{ isReview?: boolean }>();

const title = computed(() => props.isReview ? $t('%4d') : $t('%10T'));
const organizationManager = useOrganizationManager();
const patchOrganization = usePatchOrganization();
const platform = usePlatform();
const auth = useAuth();

// Not released yet: only platform admins can set the language of an organization
const availableLanguages = I18nController.shared.availableLanguages;

const errors = useErrors();
const saving = ref(false);
const pop = usePop();
const present = usePresent();
const { patched, hasChanges, addPatch, patch } = usePatch(computed(() => organizationManager.value.organization));

const { overrideIsDone, hasChanges: hasReviewChanges, save: saveReview, reviewCheckboxData } = useReview(SetupStepType.Companies);

const canEditOrganizationName = computed(() => {
    if (!platform.value.config.onlyAdminCanChangeOrganizationName) return true;

    return auth.hasPlatformFullAccess();
});

const hasSomeChanges = computed(() => {
    if (props.isReview) {
        return hasChanges.value || hasReviewChanges.value;
    }

    return hasChanges.value;
});

const draggableCompanies = useDraggableArray<Company>(() => patched.value.meta.companies, companies => addPatch({
    meta: OrganizationMetaData.patch({
        companies,
    }),
}));

watch(draggableCompanies, (companies) => {
    overrideIsDone.value = companies.length > 0;
}, { immediate: true });

const name = computed({
    get: () => patched.value.name,
    set: (name) => {
        addPatch({
            name,
        });
    },
});

const uri = computed(() => patched.value.uri);

const address = computed({
    get: () => patched.value.address,
    set: (address) => {
        addPatch({
            address,
        });
    },
});

const website = computed({
    get: () => patched.value.website,
    set: (website) => {
        addPatch({
            website,
        });
    },
});

const language = computed({
    get: () => patched.value.language,
    set: (language: Language | null) => {
        addPatch({
            language,
        });
    },
});
const canEditLanguage = computed(() => auth.hasPlatformFullAccess() && (availableLanguages.length > 1 || availableLanguages[0] !== language.value));

const recordCategories = computed(() =>
    platform.value.config.organizationLevelRecordsConfiguration.recordCategories.filter(x => x.isEnabled(patched.value)),
);

async function addCompany() {
    const company = Company.create({
        name: patched.value.name,
        address: patched.value.address,
    });

    await present({
        components: [
            AsyncComponent(() => import('./components/EditCompanyView.vue'), {
                company,
                isNew: true,
                saveHandler: (patch: AutoEncoderPatchType<Company>) => {
                    const meta = OrganizationMetaData.patch({});
                    meta.companies.addPut(
                        company.patch(patch),
                    );

                    addPatch({
                        meta,
                    });
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function editCompany(company: Company) {
    if (!company.id) {
        return;
    }
    await present({
        components: [
            AsyncComponent(() => import('./components/EditCompanyView.vue'), {
                company,
                isNew: false,
                saveHandler: (patch: AutoEncoderPatchType<Company>) => {
                    patch.id = company.id;
                    const meta = OrganizationMetaData.patch({});
                    meta.companies.addPatch(patch);

                    addPatch({
                        meta,
                    });
                },
                deleteHandler: () => {
                    const meta = OrganizationMetaData.patch({});
                    meta.companies.addDelete(company.id);

                    addPatch({
                        meta,
                    });
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function patchAnswers(patch: PatchAnswers) {
    addPatch({
        privateMeta: OrganizationPrivateMetaData.patch({ recordAnswers: patch }),
    });
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;
    try {
        errors.errorBox = null;
        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }
        await patchOrganization(patch.value, { cancelOnUnmount: false });

        if (props.isReview) {
            await saveReview();
        }

        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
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
</script>
