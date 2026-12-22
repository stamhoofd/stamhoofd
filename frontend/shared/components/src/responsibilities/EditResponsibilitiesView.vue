<template>
    <SaveView :title="title" :loading="isSubmitting" :disabled="!hasSomeChanges" @save="save">
        <template #buttons>
            <button v-tooltip="$t('%A1')" class="button icon add" type="button" @click="addResponsibility" />
        </template>

        <h1 class="larger">
            {{ title }}
        </h1>
        <p v-if="isReview">
            {{ $t('Overloop alle functies hieronder en kijk na waartoe ze toegang geven. Klik op een functie om de toegangsrechten te bekijken of aan te passen.') }}
        </p>
        <p v-else>
            {{ $t('%1dj') }}
        </p>

        <p class="info-box icon trial">
            {{ $t('%Zml') }}
        </p>

        <div v-if="review" class="container">
            <ReviewCheckbox :data="review.reviewCheckboxData.value" />
            <hr v-if="!inheritedResponsibilitiesWithGroup.length">
        </div>

        <STErrorsDefault :error-box="errors.errorBox" />

        <template v-if="inheritedResponsibilitiesWithGroup.length">
            <hr>
            <h2>{{ $t('%3n') }}</h2>
            <p>{{ $t('%A2') }}</p>

            <STList>
                <InheritedResponsibilityRow v-for="{group, responsibility, role} of inheritedResponsibilitiesWithGroup" :key="responsibility.id + (group?.id ?? '')" :responsibility="responsibility" :group="group" :role="role" @click="editInheritedResponsibility(responsibility, group, role)" />
            </STList>
        </template>

        <div v-for="group of groupedDraggableResponsibilites" :key="group.id" class="container">
            <template v-if="groupedDraggableResponsibilites.length > 1 || inheritedResponsibilitiesWithGroup.length">
                <hr>
                <h2>{{ group.title }}</h2>
                <p v-if="group.description">
                    {{ group.description }}
                </p>
            </template>

            <p v-if="!group.responsibilities.value.length" class="info-box">
                {{ $t('%A3') }}
            </p>

            <STList :model-value="group.responsibilities.value" :draggable="true" @update:model-value="group.responsibilities.value = $event;">
                <template #item="{item: responsibility}">
                    <ResponsibilityRow :responsibility="responsibility" @click="editResponsibility(responsibility)" />
                </template>
            </STList>
        </div>

        <p>
            <button class="button text" type="button" @click="addResponsibility">
                <span class="icon add" />
                <span>{{ $t('%A1') }}</span>
            </button>
        </p>

        <template v-if="!organization && auth.hasPlatformFullAccess()">
            <hr>
            <h2>{{ $t('%Zxy') }}</h2>
            <p>{{ $t('%Zxz') }}</p>

            <ArrayInput v-model="responsibilityEmailDomains" :default-value="() => ''" :title="$t('%Zy1')" error-fields="config.responsibilityEmailDomains" :error-box="errors.errorBox">
                <template #item="{index, modelValue, updateModelValue}">
                    <input :value="modelValue" class="input" type="text" inputmode="url" :placeholder="$t('%NE') + ' ' + (index + 1)" autocomplete="off" autocapitalize="off" spellcheck="false" @input="updateModelValue(($event.target as HTMLInputElement).value || '')">
                </template>

                <template #empty>
                    <p class="style-description-small">
                        {{ $t('%Zy4') }}
                    </p>
                </template>
            </ArrayInput>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { useAuth } from '#hooks/useAuth.ts';
import { useDraggableArray } from '#hooks/useDraggableArray.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { useSetupStepTranslations } from '#hooks/useSetupStepTranslations.ts';
import ArrayInput from '#inputs/ArrayInput.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import ReviewCheckbox from '#ReviewCheckbox.vue';
import { useReview } from '#useReview.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { Group } from '@stamhoofd/structures/Group.js';
import type { PermissionRoleForResponsibility } from '@stamhoofd/structures';
import { MemberResponsibility, Organization, Platform, PlatformConfig, SetupStepType } from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { useLoadAdmins } from '../admins/hooks/useLoadAdmins';
import { usePatchRoles } from '../admins/hooks/useRoles';
import InheritedResponsibilityRow from './components/InheritedResponsibilityRow.vue';
import ResponsibilityRow from './components/ResponsibilityRow.vue';

const props = withDefaults(defineProps<{
    /** Shows the checkbox to confirm the setup step. Needs an organization. */
    isReview?: boolean;
}>(), {
    isReview: false,
});

const pop = usePop();
const present = usePresent();

const organization = useOrganization();
const { load } = useLoadAdmins();

const auth = useAuth();

const { errors, save: rawSave, hasChanges, createInheritedResponsibilityRolePatchArray, responsibilities, inheritedResponsibilitiesWithGroup, patchResponsibilities, patchInheritedResponsibilityRoles, organizationPatch, platformPatch, patchedPlatform } = usePatchRoles();

const review = props.isReview ? useReview(SetupStepType.ResponsibilityPermissions) : null;
const isSubmitting = ref(false);
const hasSomeChanges = computed(() => hasChanges.value || (review?.hasChanges.value ?? false));

const responsibilityEmailDomains = computed({
    get: () => patchedPlatform.value.config.responsibilityEmailDomains,
    set: (responsibilityEmailDomains: string[]) => {
        platformPatch.value = platformPatch.value.patch(Platform.patch({
            config: PlatformConfig.patch({
                responsibilityEmailDomains: responsibilityEmailDomains as any,
            }),
        }));
    },
});

const draggableResponsibilities = useDraggableArray(() => responsibilities.value, patchResponsibilities);
const groupedDraggableResponsibilites = computed(() => {
    const nationalResponsibilites = {
        id: 'national',
        title: $t('%A4'),
        description: $t('%A5'),
        responsibilities: [] as MemberResponsibility[],
    };

    const organizationResponsibiities = {
        id: 'organization',
        title: organization.value ? $t('%109') : $t('%A6'),
        description: organization.value ? $t('%A7') : $t('%A8'),
        responsibilities: [] as MemberResponsibility[],
    };

    const groups = organization.value ? [organizationResponsibiities] : [nationalResponsibilites, organizationResponsibiities];

    for (const responsibility of draggableResponsibilities.value) {
        if (responsibility.organizationBased) {
            organizationResponsibiities.responsibilities.push(responsibility);
        } else {
            nationalResponsibilites.responsibilities.push(responsibility);
        }
    }

    return groups.map((g) => {
        return {
            ...g,
            responsibilities: computed({
                get: () => g.responsibilities,
                set: (value: MemberResponsibility[]) => {
                    const allGroups = groups.filter(gg => gg !== g).flatMap(gg => gg.responsibilities);
                    allGroups.push(...value);
                    draggableResponsibilities.value = allGroups;
                },
            }),
        };
    });
});

const title = props.isReview ? useSetupStepTranslations().getReviewTitle(SetupStepType.ResponsibilityPermissions) : $t('%3p');

async function addResponsibility() {
    const arr: PatchableArrayAutoEncoder<MemberResponsibility> = new PatchableArray();
    const responsibility = MemberResponsibility.create({});
    arr.addPut(responsibility);

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditResponsibilityView.vue'), {
                responsibility,
                isNew: true,
                saveHandler: (patch: AutoEncoderPatchType<MemberResponsibility>) => {
                    patch.id = responsibility.id;
                    arr.addPatch(patch);
                    patchResponsibilities(arr);
                },
            }),
        ],
    });
}

async function editResponsibility(responsibility: MemberResponsibility) {
    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditResponsibilityView.vue'), {
                responsibility,
                isNew: false,
                saveHandler: (patch: AutoEncoderPatchType<MemberResponsibility>) => {
                    const arr: PatchableArrayAutoEncoder<MemberResponsibility> = new PatchableArray();
                    arr.addPatch(patch);
                    patchResponsibilities(arr);
                },
                deleteHandler: () => {
                    const arr: PatchableArrayAutoEncoder<MemberResponsibility> = new PatchableArray();
                    arr.addDelete(responsibility.id);
                    patchResponsibilities(arr);
                },
            }),
        ],
    });
}

async function editInheritedResponsibility(responsibility: MemberResponsibility, group: Group | null, role: PermissionRoleForResponsibility | null) {
    let isNew = false;

    if (!role) {
        role = Group.createDefaultResponsibilityPermissions(group, responsibility);
        isNew = true;
    }

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('../admins/EditRoleView.vue'), {
                role,
                inheritedRoles: [responsibility.getPermissions(group?.id ?? null)],
                isNew,
                saveHandler: (patch: AutoEncoderPatchType<PermissionRoleForResponsibility>) => {
                    const arr = createInheritedResponsibilityRolePatchArray();
                    if (isNew) {
                        const patched = role.patch(patch);
                        arr.addPut(patched);
                    } else {
                        arr.addPatch(patch);
                    }
                    patchInheritedResponsibilityRoles(arr);
                },
                deleteHandler: isNew
                    ? null
                    : () => {
                            const arr = createInheritedResponsibilityRolePatchArray();
                            arr.addDelete(role.id);
                            patchInheritedResponsibilityRoles(arr);
                        },
            }),
        ],
    });
}

async function save() {
    if (isSubmitting.value) {
        return;
    }
    isSubmitting.value = true;

    try {
        if (review && !await review.confirm()) {
            return;
        }

        if (!hasChanges.value) {
            if (await saveReview()) {
                await close();
            }
            return;
        }

        await rawSave(async () => {
            // The view stays open when saving the review fails: don't send these changes again on retry
            organizationPatch.value = Organization.patch({});
            const isReviewSaved = await saveReview();
            // Closes the view itself when it fails, so it has to come after saving the review
            await load();
            if (isReviewSaved) {
                await close();
            }
        });
    } finally {
        isSubmitting.value = false;
    }
}

async function saveReview() {
    return !review || await review.saveConfirmed();
}

async function close() {
    new Toast($t('%HA'), 'success green').show();
    await pop({ force: true });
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
