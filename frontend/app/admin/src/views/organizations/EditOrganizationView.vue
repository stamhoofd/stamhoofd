<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save">
        <h1 class="larger">
            {{ title }}
        </h1>
        <STErrorsDefault :error-box="errors.errorBox" />

        <div class="split-inputs">
            <div>
                <STInputBox :title="$t('%3C')" error-fields="name" :error-box="errors.errorBox">
                    <input id="organization-name" ref="firstInput" v-model="name" class="input" type="text" :placeholder="$t('%3D')" autocomplete="organization" :disabled="!canEditName">
                </STInputBox>
                <p v-if="!canEditName" class="style-description-small">
                    {{ $t('%Zzx') }}
                </p>

                <AddressInput v-model="address" :optional-except-city="STAMHOOFD.userMode !== 'platform'" :title="$t('%33')" :validator="errors.validator" />
            </div>

            <div>
                <UrlInput v-model="website" :title="$t('%5I')" :placeholder="$t('%2n')" :validator="errors.validator" :required="false" />

                <p class="style-description-small">
                    {{ $t('%3H') }}
                </p>
            </div>
        </div>

        <STInputBox :title="$t('%5')" error-fields="name" :error-box="errors.errorBox">
            <OrganizationUriInput v-model="uri" :validator="errors.validator" :allow-value="props.organization.uri" />
        </STInputBox>
        <p class="style-description-small">
            {{ $t('%4') }}
        </p>

        <div v-for="category of recordCategories" :key="category.id" class="container">
            <hr>
            <FillRecordCategoryBox :category="category" :value="patched" :validator="errors.validator" :level="2" :all-optional="true" :force-mark-reviewed="false" @patch="patchAnswers" />
        </div>

        <hr>
        <h2>{{ $t('%3G') }}</h2>
        <STList>
            <SelectOrganizationTagRow v-for="tag in rootTags.filter(isVisible)" :key="tag.id" :organization="patched" :tag="tag" :lock-value="canEditTags ? null : isSelected(tag)" @patch:organization="addPatch" />
        </STList>

        <div v-for="tag in allTagsWithChildren.filter(isVisible)" :key="tag.id" class="container">
            <JumpToContainer :visible="isSelected(tag)">
                <hr>
                <h2>{{ $t('%3G') }} → {{ tag.name }}</h2>
                <STList>
                    <SelectOrganizationTagRow v-for="childTag in tagIdsToTags(tag.childTags).filter(isVisible)" :key="childTag.id" :organization="patched" :tag="childTag" :lock-value="canEditTags ? null : isSelected(childTag)" @patch:organization="addPatch" />
                </STList>
            </JumpToContainer>
        </div>

        <template v-if="auth.hasFullPlatformAccess()">
            <hr>
            <h2>{{ $t('%1H0') }}</h2>

            <STList>
                <CheckboxListItem v-model="active" :label="$t('%1H0')" :description="$t(`%Gj`)" />
                <CheckboxListItem v-if="canPlanAnonymization" v-model="planAnonymization" data-testid="plan-anonymization" :label="$t('Gegevens anonimiseren')" :description="$t('Verwijdert de persoonsgegevens van deze vereniging definitief vanaf een datum die je kiest.')" />
            </STList>

            <template v-if="canPlanAnonymization && anonymizeAfter">
                <STInputBox :title="$t('Anonimiseren vanaf')" error-fields="anonymizeAfter" :error-box="errors.errorBox">
                    <DateSelection v-model="anonymizeAfter" :required="true" :time="{hours: 0, minutes: 0}" />
                </STInputBox>
                <p class="warning-box">
                    {{ $t('Vanaf {date} worden alle persoonsgegevens van deze vereniging definitief verwijderd: leden, bestellingen, betalingen, e-mails, logboeken, beheerders en accounts. Dit kan niet ongedaan gemaakt worden. Enkel de boekhoudkundige gegevens blijven bewaard.', { date: Formatter.date(anonymizeAfter, true) }) }}
                </p>
            </template>
            <p v-else-if="canPlanAnonymization" class="info-box">
                {{ $t('De gegevens van deze vereniging blijven bewaard. Stel een anonimisatiedatum in om een anonimisatie in te plannen.') }}
            </p>
            <p v-if="patched.anonymizedAt" class="info-box">
                {{ $t('De gegevens van deze vereniging zijn geanonimiseerd op {date}.', { date: Formatter.date(patched.anonymizedAt, true) }) }}
            </p>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import JumpToContainer from '@stamhoofd/components/containers/JumpToContainer.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import AddressInput from '@stamhoofd/components/inputs/AddressInput.vue';
import CheckboxListItem from '@stamhoofd/components/inputs/CheckboxListItem.vue';
import DateSelection from '@stamhoofd/components/inputs/DateSelection.vue';
import UrlInput from '@stamhoofd/components/inputs/UrlInput.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import FillRecordCategoryBox from '@stamhoofd/components/records/components/FillRecordCategoryBox.vue';
import type { OrganizationTag, PatchAnswers } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { Organization, OrganizationMetaData, OrganizationPrivateMetaData, TagHelper } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref, watch } from 'vue';
import OrganizationUriInput from './components/OrganizationUriInput.vue';
import SelectOrganizationTagRow from './tags/components/SelectOrganizationTagRow.vue';

const platform = usePlatform();
const errors = useErrors();
const pop = usePop();
const auth = useAuth();

const props = defineProps<{
    organization: Organization;
    isNew: boolean;
    saveHandler: (patch: AutoEncoderPatchType<Organization>) => Promise<void>;
}>();

const { patched, hasChanges, addPatch, patch } = usePatch(props.organization);

const context = useContext();

const saving = ref(false);

const title = computed(() => props.isNew ? $t('%3E') : $t('%38'));

const name = computed({
    get: () => patched.value.name,
    set: (value) => {
        addPatch({ name: value });

        if (props.isNew && !props.organization.uri) {
            addPatch({ uri: Formatter.slug(value) });
        }
    },
});

const uri = computed({
    get: () => patched.value.uri,
    set: value => addPatch({ uri: value }),
});

const address = computed({
    get: () => patched.value.address,
    set: value => addPatch({ address: value }),
});

const website = computed({
    get: () => patched.value.website,
    set: value => addPatch({ website: value }),
});

const active = computed({
    get: () => patched.value.active,
    set: (value) => {
        if (value) {
            // An active organization is never anonymized
            addPatch({ active: true, anonymizeAfter: null });
        } else {
            // Keeps the date an inactive organization already had
            addPatch({ active: false, anonymizeAfter: props.organization.active ? null : props.organization.anonymizeAfter });
        }
    },
});

// A platform archives its organizations, it never anonymizes them
const canPlanAnonymization = computed(() =>
    STAMHOOFD.userMode === 'organization' && !props.isNew && !patched.value.active && !patched.value.anonymizedAt,
);

const anonymizeAfter = computed({
    get: () => patched.value.anonymizeAfter,
    set: value => addPatch({ anonymizeAfter: value }),
});

const planAnonymization = computed({
    get: () => anonymizeAfter.value !== null,
    set: (value) => {
        if (!value) {
            anonymizeAfter.value = null;
            return;
        }
        anonymizeAfter.value = Formatter.luxon()
            .plus({ days: Organization.defaultAnonymizeAfterDays })
            .startOf('day')
            .toJSDate();
    },
});

function patchAnswers(patch: PatchAnswers) {
    addPatch({
        privateMeta: OrganizationPrivateMetaData.patch({ recordAnswers: patch }),
    });
}

const recordCategories = computed(() =>
    platform.value.config.organizationLevelRecordsConfiguration.getEnabledCategories(patched.value),
);

const platformTags = computed(() => platform.value.config.tags);
const rootTags = computed(() => TagHelper.getRootTags(platformTags.value));
const selectedTagIds = computed(() => patched.value.meta.tags);
const selectedTags = computed(() => tagIdsToTags(selectedTagIds.value));
const allTagsWithChildren = computed(() => platformTags.value.filter(tag => tag.childTags.length > 0));
const selectedTagsWithChildren = computed(() => selectedTags.value.filter(tag => tag.childTags.length > 0));

const canEditName = computed(() => props.isNew || !platform.value.config.onlyAdminCanChangeOrganizationName || auth.hasPlatformFullAccess());

// Only full platform admins can change the tags of existing organizations
const canEditTags = props.isNew || auth.hasPlatformFullAccess();

// Admins without full platform access only see the tags they can create organizations with, or have access to
const visibleTagIds = computed(() => {
    if (auth.hasPlatformFullAccess()) {
        return null;
    }
    const allTags = platformTags.value;
    let tagIds: string[];
    if (props.isNew) {
        const managed = allTags.filter(tag => auth.platformPermissions?.hasResourceAccessRight(PermissionsResourceType.OrganizationTags, tag.id, AccessRight.PlatformCreateOrganizations)).map(tag => tag.id);
        tagIds = [...managed, ...managed.flatMap(id => TagHelper.getAllDescendants(id, { allTags }))];
    } else {
        const accessible = auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Read);
        if (accessible === 'all') {
            return null;
        }
        tagIds = accessible.map(tag => tag.id);
    }
    return new Set([...tagIds, ...tagIds.flatMap(id => TagHelper.getAllAncestors(id, { allTags }))]);
});

function isVisible(tag: OrganizationTag) {
    return visibleTagIds.value?.has(tag.id) ?? true;
}

watch(() => selectedTagsWithChildren.value, (selectedTagsWithChildren) => {
    const tagIds = selectedTagIds.value;

    // delete tags that are subtags of tags that are not selected
    const tagsToDelete = tagIds.filter(tagId =>
        !(rootTags.value.some(rootTag => rootTag.id === tagId)
            || selectedTagsWithChildren.some(tagWithChildren => tagWithChildren.childTags.includes(tagId))
        ));

    if (tagsToDelete.length > 0) {
        setTagIds(tagIds.filter(id => !tagsToDelete.includes(id)));
    }
}, { immediate: true });

function isSelected(tag: OrganizationTag): boolean {
    return selectedTagIds.value.includes(tag.id);
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;

    if (!await errors.validator.validate()) {
        saving.value = false;
        return;
    }

    try {
        if (name.value.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'name',
                message: $t('%3A'),
            });
        }

        const plannedAnonymization = patch.value.anonymizeAfter;
        const isPlanChanged = plannedAnonymization?.getTime() !== props.organization.anonymizeAfter?.getTime();
        if (plannedAnonymization && isPlanChanged && !await CenteredMessage.confirm({
            title: $t('Ben je zeker dat je de gegevens van {name} wilt laten verwijderen?', { name: name.value }),
            description: $t('Vanaf {date} worden alle persoonsgegevens van deze vereniging definitief verwijderd. Dit kan niet ongedaan gemaakt worden.', { date: Formatter.date(plannedAnonymization, true) }),
            confirmText: $t('Ja, anonimiseren'),
            availabilityDelay: 2_000,
        })) {
            saving.value = false;
            return;
        }

        await props.saveHandler(patch.value);

        // Reload platform in the background
        await context.value.fetchPlatform();

        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

function tagIdsToTags(ids: string[]) {
    return ids.map(id => platformTags.value.find(pt => pt.id === id)).filter(x => x !== undefined);
}

function setTagIds(tagIds: string[]) {
    addPatch({
        meta: OrganizationMetaData.patch({
            tags: tagIds as any,
        }),
    });
}

defineExpose({
    shouldNavigateAway,
});
</script>
