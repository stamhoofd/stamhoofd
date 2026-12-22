<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" :deleting="deleting" @save="save" v-on="!isNew && deleteHandler ? { delete: doDelete } : {}">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t('%1Os') ">
            <input v-model="name" class="input" type="text" :placeholder="$t('%1Os') ">
        </STInputBox>

        <STInputBox :title="$t('%6o')" error-fields="settings.description" :error-box="errors.errorBox" class="max">
            <textarea v-model="description" class="input" :placeholder="$t('%14p')" autocomplete="off" />
        </STInputBox>

        <Checkbox v-if="app === 'admin'" v-model="notOrganizationBased">
            {{ $t('%jK') }}
        </Checkbox>

        <template v-if="showsMemberCounts || hasJudicialRecord">
            <hr>
            <h2>{{ $t('%9V') }}</h2>
        </template>

        <div v-if="showsMemberCounts" class="split-inputs">
            <NumberInputBox v-model="minimumMembers" error-fields="settings.minAge" :error-box="errors.errorBox" :title="$t(`%jX`)" :required="false" :placeholder="$t(`%1FW`)" :validator="errors.validator" />

            <NumberInputBox v-model="maximumMembers" error-fields="settings.maxAge" :error-box="errors.errorBox" :title="$t(`%jY`)" :required="false" :placeholder="$t(`%4a`)" :validator="errors.validator" />
        </div>

        <JudicialRecordSecurityKeyNotice v-if="hasJudicialRecord && hasSecurityKey === false" @add="addSecurityKey(() => requiresJudicialRecord = true)" />

        <STList v-if="hasJudicialRecord">
            <STListItem :selectable="!needsSecurityKey" :disabled="needsSecurityKey" element-name="label">
                <template #left>
                    <Checkbox v-model="requiresJudicialRecord" :disabled="needsSecurityKey" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%aEG') }}
                </h3>
                <p class="style-description-small">
                    <I18nComponent :t="$t('%aAe')">
                        <template #age>
                            <span @click="onAgeClick">
                                <FloatInlineInput ref="ageInput" v-model="judicialRecordAge" :min="0" :max="99" :disabled="!requiresJudicialRecord" :label="$t('%aCR')" />
                            </span>
                        </template>
                    </I18nComponent>
                </p>
                <p class="style-description-small">
                    {{ $t('Leden zonder geldig uittreksel krijgen daarvoor automatisch een e-mail, en elke maand een herinnering.') }}
                </p>
            </STListItem>
        </STList>

        <JumpToContainer :visible="organizationTagIds !== null">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%wP') }}</div>
                <div>
                    <button type="button" class="button icon trash" @click="organizationTagIds = null" />
                </div>
            </h2>
            <p>{{ $t('%jL') }}</p>

            <TagIdsInput v-model="organizationTagIds" :validator="errors.validator" />
        </JumpToContainer>

        <JumpToContainer :visible="defaultAgeGroupIds !== null">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%P4') }}</div>
                <div>
                    <button type="button" class="button icon trash" @click="defaultAgeGroupIds = null" />
                </div>
            </h2>

            <p>{{ $t('%jM') }}</p>

            <DefaultAgeGroupIdsInput v-model="defaultAgeGroupIds" :validator="errors.validator" :should-select-at-least-one="true" />

            <hr>
            <h2>{{ $t('%jN') }}</h2>

            <p>{{ $t('%8Z') }}</p>

            <STList>
                <STListItem element-name="label" :selectable="true">
                    <template #left>
                        <Radio v-model="groupPermissionLevel" :value="PermissionLevel.None" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1FW') }}
                    </h3>
                </STListItem>

                <STListItem element-name="label" :selectable="true">
                    <template #left>
                        <Radio v-model="groupPermissionLevel" :value="PermissionLevel.Read" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%jO') }}
                    </h3>
                </STListItem>

                <STListItem element-name="label" :selectable="true">
                    <template #left>
                        <Radio v-model="groupPermissionLevel" :value="PermissionLevel.Write" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%jP') }}
                    </h3>
                </STListItem>

                <STListItem element-name="label" :selectable="true">
                    <template #left>
                        <Radio v-model="groupPermissionLevel" :value="PermissionLevel.Full" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%Z1') }}
                    </h3>
                </STListItem>
            </STList>
        </JumpToContainer>

        <template v-if="organizationTagIds === null || defaultAgeGroupIds === null">
            <hr>
            <STList>
                <template v-if="app === 'admin'">
                    <STListItem v-if="organizationTagIds === null && organizationBased" :selectable="true" element-name="button" @click="organizationTagIds = []">
                        <template #left>
                            <span class="icon add gray" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%jQ') }}
                        </h3>
                    </STListItem>

                    <STListItem v-if="defaultAgeGroupIds === null && organizationBased" :selectable="true" element-name="button" @click="defaultAgeGroupIds = []">
                        <template #left>
                            <span class="icon add gray" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%jR') }}
                        </h3>

                        <p class="style-description-small">
                            {{ $t('%jS') }}
                        </p>
                    </STListItem>
                </template>

                <STListItem :selectable="true" element-name="button" @click="editPermissions">
                    <template #left>
                        <span class="icon privacy gray" />
                    </template>

                    <h3 v-if="!permissions" class="style-title-list">
                        {{ $t('%jT') }}
                    </h3>
                    <h3 v-else class="style-title-list">
                        {{ $t('%jU') }}
                    </h3>

                    <p v-if="organizationBased" class="style-description-small">
                        {{ $t('%jV') }}
                    </p>
                    <p v-else class="style-description-small">
                        {{ $t('%jW') }}
                    </p>
                </STListItem>
            </STList>
        </template>
    </SaveView>
</template>

<script setup lang="ts">

import JumpToContainer from '#containers/JumpToContainer.vue';
import { useAppContext } from '#context/appContext.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import DefaultAgeGroupIdsInput from '#inputs/DefaultAgeGroupIdsInput.vue';
import TagIdsInput from '#inputs/TagIdsInput.vue';
import SaveView from '#navigation/SaveView.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { MemberResponsibility } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionRoleForResponsibility, hasJudicialRecordFeature } from '@stamhoofd/structures';
import { computed, nextTick, ref, useTemplateRef, watchEffect } from 'vue';
import I18nComponent from '@stamhoofd/frontend-i18n/I18nComponent';
import FloatInlineInput from '../inputs/FloatInlineInput.vue';
import NumberInputBox from '../inputs/NumberInputBox.vue';
import JudicialRecordSecurityKeyNotice from '../judicial-record/JudicialRecordSecurityKeyNotice.vue';
import { useHasSecurityKey } from '../security-keys/useHasSecurityKey.ts';

const DEFAULT_JUDICIAL_RECORD_MINIMUM_AGE = 20;

const ageInput = useTemplateRef('ageInput');

const errors = useErrors();
const saving = ref(false);
const deleting = ref(false);

const present = usePresent();

const props = defineProps<{
    responsibility: MemberResponsibility;
    isNew: boolean;
    saveHandler: (p: AutoEncoderPatchType<MemberResponsibility>) => Promise<void>;
    deleteHandler: (() => Promise<void>) | null;
}>();
const title = computed(() => props.isNew ? $t('%3o') : $t('%3m'));
const pop = usePop();
const app = useAppContext();
const platform = usePlatform();
const organization = useOrganization();

/**
 * On a platform the platform reviews every extract, so there an organization cannot ask for one with a
 * responsibility it defines itself.
 */
const hasJudicialRecord = computed(() => (!organization.value || STAMHOOFD.userMode === 'organization') && hasJudicialRecordFeature({ platform: platform.value, organization: organization.value }));

const { hasSecurityKey, addSecurityKey } = useHasSecurityKey();

const { patched, addPatch, hasChanges, patch } = usePatch(props.responsibility);

watchEffect(() => {
    if (patched.value.permissions && patched.value.permissions.name !== patched.value.name) {
        addPatch({
            permissions: PermissionRoleForResponsibility.patch({ name: patched.value.name }),
        });
    }
});

const save = async () => {
    if (saving.value || deleting.value) {
        return;
    }
    saving.value = true;
    try {
        if (name.value.length < 2) {
            throw new SimpleError({
                code: 'invalid_field',
                message: $t('%56'),
                field: 'name',
            });
        }

        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }

        await props.saveHandler(patch.value);
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    saving.value = false;
};

const doDelete = async () => {
    if (saving.value || deleting.value) {
        return;
    }

    if (!props.deleteHandler) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: name.value.toString() ? $t('%Zn2', { name: name.value.toString() }) : $t('Deze functie verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%3j'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    deleting.value = true;
    try {
        await props.deleteHandler();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    deleting.value = false;
};

const name = computed({
    get: () => patched.value.name,
    set: name => addPatch({ name }),
});

const description = computed({
    get: () => patched.value.description,
    set: description => addPatch({ description }),
});

const minimumMembers = computed({
    get: () => patched.value.minimumMembers,
    set: minimumMembers => addPatch({ minimumMembers }),
});

const maximumMembers = computed({
    get: () => patched.value.maximumMembers,
    set: maximumMembers => addPatch({ maximumMembers }),
});

const organizationTagIds = computed({
    get: () => patched.value.organizationTagIds,
    set: organizationTagIds => addPatch({
        organizationTagIds: organizationTagIds as any,
    }),
});

const defaultAgeGroupIds = computed({
    get: () => patched.value.defaultAgeGroupIds,
    set: defaultAgeGroupIds => addPatch({
        defaultAgeGroupIds: defaultAgeGroupIds as any,
    }),
});

const groupPermissionLevel = computed({
    get: () => patched.value.groupPermissionLevel,
    set: groupPermissionLevel => addPatch({ groupPermissionLevel }),
});

const permissions = computed({
    get: () => patched.value.permissions,
    set: permissions => addPatch({ permissions }),
});

const judicialRecordMinimumAge = computed({
    get: () => patched.value.judicialRecordMinimumAge,
    set: judicialRecordMinimumAge => addPatch({ judicialRecordMinimumAge }),
});

const judicialRecordAge = computed({
    get: () => judicialRecordMinimumAge.value ?? DEFAULT_JUDICIAL_RECORD_MINIMUM_AGE,
    set: age => judicialRecordMinimumAge.value = age,
});

const requiresJudicialRecord = computed({
    get: () => judicialRecordMinimumAge.value !== null,
    set: requiresJudicialRecord => judicialRecordMinimumAge.value = requiresJudicialRecord ? DEFAULT_JUDICIAL_RECORD_MINIMUM_AGE : null,
});

/** Nobody could open the extracts yet. What was already asked can still be switched off. */
const needsSecurityKey = computed(() => hasSecurityKey.value === false && !requiresJudicialRecord.value);

/**
 * The age is its own control inside the list item, so a click on it never toggles the checkbox of the
 * surrounding label. While the responsibility asks for no extract yet, clicking the age switches it on
 * and starts editing in one go.
 */
async function onAgeClick(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();

    if (needsSecurityKey.value) {
        return;
    }

    if (!requiresJudicialRecord.value) {
        requiresJudicialRecord.value = true;
    }

    await nextTick();
    ageInput.value?.focus();
}

const showsMemberCounts = computed(() => organizationBased.value && app === 'admin');

const organizationBased = computed({
    get: () => patched.value.organizationBased,
    set: organizationBased => addPatch({ organizationBased }),
});

const notOrganizationBased = computed({
    get: () => !organizationBased.value,
    set: notOrganizationBased => organizationBased.value = !notOrganizationBased,
});

async function editPermissions() {
    let isNew = false;
    let role = permissions.value;

    if (!role) {
        role = PermissionRoleForResponsibility.create({
            name: name.value,
            responsibilityId: props.responsibility.id,
            responsibilityGroupId: null,
        });
        isNew = true;
    }

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('#admins/EditRoleView.vue'), {
                role,
                isNew,
                scope: organizationBased.value ? 'organization' : 'admin',
                saveHandler: (patch: AutoEncoderPatchType<PermissionRoleForResponsibility>) => {
                    if (isNew) {
                        addPatch({
                            permissions: role.patch(patch),
                        });
                    } else {
                        addPatch({
                            permissions: patch,
                        });
                    }
                },
                deleteHandler: isNew
                    ? null
                    : () => {
                            permissions.value = null;
                        },
            }),
        ],
    });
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

defineExpose({
    shouldNavigateAway,
});
</script>
