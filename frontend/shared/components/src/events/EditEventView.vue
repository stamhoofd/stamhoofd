<template>
    <SaveView :title="title" :disabled="!hasChanges" :loading="saving" :deleting="deleting" @save="save" v-on="!isNew ? {delete: deleteMe} : {}">
        <template v-if="!isNew" #buttons>
            <button class="button icon history" type="button" @click="viewAudit" />
        </template>
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <div class="split-inputs">
            <TInput v-model="name" :title="$t('%1Os')" :placeholder="$t('%1Os')" error-fields="name" :error-box="errors.errorBox" :autofocus="isNew" enterkeyhint="next" />

            <STInputBox v-if="eventTypes.length > 1" error-fields="type" :error-box="errors.errorBox" :title="$t(`%1B`)">
                <STDropdown v-if="hasEventTypes" v-model="typeId" width="full" :options="typeOptions" :label="$t(`%1B`)" data-testid="event-type" />
                <Dropdown v-else v-model="typeId">
                    <option v-for="t of eventTypes" :key="t.id" :value="t.id">
                        {{ t.name }}
                    </option>
                </Dropdown>
            </STInputBox>
        </div>
        <p v-if="type" class="style-description-block">
            {{ type.description }}
        </p>

        <TWYSIWYGTextInput v-model="description" :title="$t('%6o')" :placeholder="$t('%7Q')" error-fields="meta.description" :error-box="errors.errorBox" :validator="errors.validator" class="max" />

        <hr>
        <h2>{{ $t('%7R') }}</h2>

        <Checkbox v-if="!type || (type.maximumDays !== 1 && (type.minimumDays ?? 1) <= 1)" v-model="multipleDays">
            {{ $t('%7S') }}
        </Checkbox>

        <div class="split-inputs">
            <STInputBox :title="multipleDays ? $t(`%1Of`) : $t(`%7R`)" error-fields="startDate" :error-box="errors.errorBox">
                <DateSelection v-model="startDate" />
            </STInputBox>
            <TimeInput v-if="multipleDays" v-model="startDate" :title="$t('%5M')" :validator="errors.validator" />
        </div>

        <div class="split-inputs">
            <STInputBox v-if="multipleDays || (type && type.minimumDays !== null && type.minimumDays > 1)" error-fields="endDate" :error-box="errors.errorBox" :title="$t(`%1P8`)">
                <DateSelection v-model="endDate" />
            </STInputBox>
            <TimeInput v-else v-model="startDate" :title="$t('%5M')" :validator="errors.validator" />
            <TimeInput v-model="endDate" :validator="errors.validator" :title="$t(`%ze`)" />
        </div>

        <p v-if="periodProblemText" class="warning-box">
            {{ periodProblemText }}
        </p>

        <hr>
        <h2>{{ $t('%1CP') }}</h2>

        <STList>
            <STListItem v-if="canSetNationalActivity || isNationalActivity" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="isNationalActivity" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%7T') }}
                </h3>
            </STListItem>

            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="visible" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%7U') }}
                </h3>
            </STListItem>

            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="allowNonMembers" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%ZdM') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%ZdT') }}
                </p>
                <p v-if="allowNonMembers && organization?.meta.blockCreatingNewMembers" class="warning-box">
                    {{ $t('%Zdf') }}
                </p>
            </STListItem>
        </STList>

        <!-- The default of the organization decides who sees who is coming -->
        <template v-if="hasAttendance && !isNationalActivity && !isLoadingOrganization">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Aanwezigheden') }}
            </STTitle>
            <STList>
                <STCheckboxListItem v-model="attendanceEnabled" :title="$t('Aanwezigheden bijhouden')" data-testid="attendance-enabled" />
                <AttendanceByMembersListItem v-if="attendanceEnabled && patched.meta.visible" v-model="attendanceByMembers" v-model:days-before="attendanceDaysBefore" :description="$t('Zet dit uit als je enkel wil opnemen wie er echt was.')" />
                <STCheckboxListItem v-else-if="attendanceEnabled" :model-value="false" disabled :title="$t('Leden kunnen vooraf laten weten of ze komen')" :description="$t('Kan enkel als de activiteit zichtbaar is in de kalender.')" />
                <STCheckboxListItem v-if="attendanceEnabled && patched.meta.visible && attendanceByMembers" v-model="showAttendances" :title="$t('Leden zien van elkaar wie er komt')" :description="$t('Tot het einde van de activiteit. Wie daar niet mee instemt, is anoniem.')" data-testid="show-attendances" />
            </STList>
        </template>

        <template v-if="canSetNationalActivity && externalOrganization">
            <hr>
            <h2>{{ $t('%16T') }}</h2>
            <p>{{ $t('%16U') }}</p>

            <STList>
                <STListItem v-if="externalOrganization" :selectable="!organization" @click="organization ? undefined : chooseOrganizer($t('%16V'), canSelectOrganization)">
                    <template #left>
                        <OrganizationThumbnail :organization="externalOrganization" />
                    </template>

                    <h3 class="style-title-list">
                        {{ externalOrganization.name }}
                    </h3>

                    <template v-if="!organization" #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>
        </template>

        <JumpToContainer :visible="isNationalActivity && organizationTagIds !== null">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%ae') }}</div>
                <div>
                    <button v-if="!hasTagRestrictions" type="button" class="button icon trash" @click="deleteTagRestriction" />
                </div>
            </h2>
            <p>{{ $t('%af') }}</p>

            <TagIdsInput v-model="organizationTagIds" :is-tag-enabled-predicate="isTagEnabledPredicate" :validator="errors.validator" />
        </JumpToContainer>

        <JumpToContainer :visible="defaultAgeGroupIds !== null">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%3M') }}</div>
                <div>
                    <button type="button" class="button icon trash" @click="deleteDefaultAgeGroupRestriction" />
                </div>
            </h2>

            <p>{{ $t('%7I') }}</p>

            <DefaultAgeGroupIdsInput v-model="defaultAgeGroupIds" :validator="errors.validator" />
        </JumpToContainer>

        <JumpToContainer :visible="groups !== null">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%P4') }}</div>
                <div>
                    <button v-if="!hasGroupRestrictions" type="button" class="button icon trash" @click="deleteGroupsRestriction" />
                </div>
            </h2>

            <p>{{ $t('%7J') }}</p>

            <p v-if="!organization || !externalOrganization || externalOrganization?.id !== organization.id" class="info-box">
                {{ $t('%7K') }}
            </p>
            <GroupsInput v-else v-model="groups" :date="startDate" :is-group-enabled-operator="isGroupEnabledOperator" />
        </JumpToContainer>

        <!-- A new key renders the location again, so the view doesn't jump to a location we filled in -->
        <JumpToContainer :key="locationFillCount" :visible="!!location">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%8a') }}</div>
                <div>
                    <button type="button" class="button icon trash" @click="deleteLocation" />
                </div>
            </h2>

            <STInputBox :title="$t('%7L')" error-fields="location.name" :error-box="errors.errorBox">
                <input ref="firstInput" v-model="locationName" class="input" type="text" autocomplete="off" enterkeyhint="next" :placeholder="$t(`%U5`)">
            </STInputBox>

            <AddressInput v-model="locationAddress" :nullable="true" :required="isLocationRequired" :validator="errors.validator" :title="$t(`%U6`)" />
        </JumpToContainer>

        <JumpToContainer :visible="!!coverPhoto">
            <hr>
            <h2 class="style-with-button">
                <div>{{ $t('%7M') }}</div>
                <div>
                    <button v-if="coverPhoto" type="button" class="button text only-icon-smartphone" @click="coverPhoto = null">
                        <span class="icon trash" />
                        <span>{{ $t('%CJ') }}</span>
                    </button>
                    <CropImageButton v-model="coverPhoto" :formats="coverPhotoFormats" :resolutions="resolutions" />
                    <UploadButton v-model="coverPhoto" :formats="coverPhotoFormats" :validator="errors.validator" :text="coverPhoto ? $t(`%He`) : $t(`%Hf`)" :resolutions="resolutions" />
                </div>
            </h2>

            <ImageComponent v-if="coverPhoto" :image="coverPhoto" :auto-height="true" />
        </JumpToContainer>

        <JumpToContainer :visible="forceShowAge || minAge !== null || maxAge !== null">
            <hr>
            <h2>{{ $t('%1Fv') }}</h2>

            <div class="split-inputs">
                <STInputBox error-fields="settings.minAge" :error-box="errors.errorBox" :title="$t(`%Hm`)">
                    <AgeInput v-model="minAge" :year="startDate.getFullYear()" :nullable="true" :placeholder="$t(`%4a`)" />
                </STInputBox>

                <STInputBox error-fields="settings.maxAge" :error-box="errors.errorBox" :title="$t(`%Hn`)">
                    <AgeInput v-model="maxAge" :year="startDate.getFullYear()" :nullable="true" :placeholder="$t(`%4a`)" />
                </STInputBox>
            </div>
            <p class="style-description-small">
                *{{ $t('%cX') }}{{ startDate.getFullYear() }}.<template v-if="externalOrganization?.address.country === Country.Belgium">
                    {{ $t('%cY') }}
                </template>
            </p>
        </JumpToContainer>

        <hr>
        <STList>
            <STListItem v-if="defaultAgeGroupIds === null && isNationalActivity" :selectable="true" element-name="button" @click="addDefaultAgeGroupRestriction">
                <template #left>
                    <span class="icon add gray" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%7N') }}
                </h3>
            </STListItem>

            <STListItem v-if="!isNationalActivity && externalOrganization && organization && organization.id === externalOrganization.id && groups === null && !hasGroupRestrictions" :selectable="true" element-name="button" @click="addGroupsRestriction">
                <template #left>
                    <span class="icon add gray" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%7O') }}
                </h3>
            </STListItem>

            <STListItem v-if="isNationalActivity && organizationTagIds === null" :selectable="true" element-name="button" @click="addTagRestriction">
                <template #left>
                    <span class="icon add gray" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%7P') }}
                </h3>
            </STListItem>

            <STListItem v-if="!location" :selectable="true" element-name="button" @click="addLocation">
                <template #left>
                    <span class="icon location gray" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%4S') }}
                </h3>
            </STListItem>

            <STListItem v-if="!coverPhoto" :selectable="true" element-name="label" class="button">
                <template #left>
                    <span class="icon camera gray" />
                </template>

                <UploadButton v-model="coverPhoto" :formats="coverPhotoFormats" :validator="errors.validator" :resolutions="resolutions" element-name="div">
                    <h3 class="style-title-list">
                        {{ $t('%4Z') }}
                    </h3>
                </UploadButton>
            </STListItem>

            <STListItem v-if="!(forceShowAge || minAge !== null || maxAge !== null)" :selectable="true" element-name="button" @click="addAgeRestriction">
                <template #left>
                    <span class="icon membership-filled gray" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%1Fw') }}
                </h3>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script setup lang="ts">

import { coverPhotoFormats } from '#images/imageFormats.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import OrganizationThumbnail from '#thumbnails/OrganizationThumbnail.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { useExternalOrganization, useLoadOrganization } from '#groups/hooks/useExternalOrganization.ts';
import AttendanceByMembersListItem from '#attendance/AttendanceByMembersListItem.vue';
import AddressInput from '#inputs/AddressInput.vue';
import AgeInput from '#inputs/AgeInput.vue';
import DateSelection from '#inputs/DateSelection.vue';
import Dropdown from '#inputs/Dropdown.vue';
import TagIdsInput from '#inputs/TagIdsInput.vue';
import TInput from '#inputs/TInput.vue';
import TimeInput from '#inputs/TimeInput.vue';
import { providePickedPhotos } from '#images/useImageEditor.ts';
import CropImageButton from '#inputs/CropImageButton.vue';
import UploadButton from '#inputs/UploadButton.vue';
import TWYSIWYGTextInput from '#inputs/TWYSIWYGTextInput.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import ImageComponent from '#views/ImageComponent.vue';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, deepSetArray, PatchableArray } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { Organization } from '@stamhoofd/structures';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { eventTypesFeatureFlag } from '@stamhoofd/structures/helpers/eventTypesFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { Event, EventLocation, EventMeta, getEventTypes, PlatformEventType, ResolutionRequest } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { Country } from '@stamhoofd/types/Country';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watch, watchEffect } from 'vue';
import JumpToContainer from '../containers/JumpToContainer.vue';
import { useErrors } from '../errors/useErrors';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import DefaultAgeGroupIdsInput from '../inputs/DefaultAgeGroupIdsInput.vue';
import GroupsInput from '../inputs/GroupsInput.vue';

import { useEventPermissions } from './composables/useEventPermissions';
import { useEventPeriodProblem } from './composables/useEventPeriodProblem';
import { getEventTypeLook } from './types/eventTypeLook';
import { useFillEventTypeDefaults } from './types/useFillEventTypeDefaults';

const props = withDefaults(
    defineProps<{
        isNew: boolean;
        event: Event;
        /** Fills in the defaults of the type. Not for a duplicate, which keeps the values of the original. */
        fillTypeDefaults?: boolean;
        callback?: (() => void) | null;
    }>(),
    {
        fillTypeDefaults: false,
        callback: null,
    },
);

const errors = useErrors();
// Uploading and cropping the cover photo are separate buttons
providePickedPhotos();
const { hasChanges, patched, addPatch, patch } = usePatch(props.event);
const title = computed(() => props.isNew ? $t('%vO') : $t('%vP'));
const saving = ref(false);
const deleting = ref(false);
const forceShowAge = ref(props.event.meta.minAge !== null || props.event.meta.maxAge !== null);

const context = useContext();
const pop = usePop();
const organization = useOrganization();
const present = usePresent();
const platform = usePlatform();
const eventPermissions = useEventPermissions();
const getFeatureFlag = useFeatureFlag();

/** With the private settings, such as the feature flags. The admin app chooses an organization without them. */
const fullOrganization = ref(null) as Ref<Organization | null>;
const loadOrganization = useLoadOrganization();

const { externalOrganization, choose: chooseOrganizer } = useExternalOrganization(
    computed({
        get: () => patched.value.organizationId,
        set: organizationId => addPatch({
            organizationId,
        }),
    }),
    fullOrganization,
);

watch(externalOrganization, async (chosen) => {
    if (!chosen || organization.value || chosen.privateMeta || fullOrganization.value?.id === chosen.id) {
        return;
    }
    try {
        fullOrganization.value = await loadOrganization(chosen.id);
    } catch (e) {
        reportCaughtException('browser.components.edit_event_view')(e);
    }
}, { immediate: true });

// In the admin app, the organization of the event is not the one of the context
const hasAttendance = computed(() => hasAttendanceFeature({ platform: platform.value, organization: externalOrganization.value }));
const hasEventTypes = computed(() => getFeatureFlag(eventTypesFeatureFlag) || !!externalOrganization.value?.privateMeta?.featureFlags.includes(eventTypesFeatureFlag));

async function viewAudit() {
    await present({
        components: [
            AsyncComponent(() => import('#audit-logs/AuditLogsView.vue'), {
                objectIds: [props.event.id],
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const isLoadingOrganization = computed(() => patched.value.organizationId !== null && !externalOrganization.value);

/** The types the user can choose. National activities only have the types of the platform. */
const eventTypes = computed(() => {
    if (isLoadingOrganization.value) {
        return [];
    }

    // An existing activity keeps its type, also when it was deleted or when the user can't add activities of that type
    const currentTypeId = !props.isNew && patched.value.organizationId === props.event.organizationId ? props.event.typeId : '';
    const allTypes = getEventTypes({ platform: platform.value, organization: externalOrganization.value });
    const types = allTypes.filter(t => t.id === currentTypeId || eventPermissions.canUseType(patched.value, t.id));

    if (currentTypeId && !allTypes.some(t => t.id === currentTypeId)) {
        types.push(PlatformEventType.create({ id: currentTypeId, name: $t('Verwijderd type') }));
    }
    return types;
});

const typeOptions = computed(() => eventTypes.value.map((t) => {
    const { icon, color } = getEventTypeLook(t);
    return { value: t.id, label: t.name, color, ...('src' in icon ? { image: icon.src } : icon) };
}));

const type = computed(() => eventTypes.value.find(e => e.id === patched.value.typeId) ?? null);

const isLocationRequired = computed(() => type.value?.isLocationRequired ?? false);

const multipleDays = computed({
    get: () => {
        return Formatter.dateNumber(patched.value.startDate, true) !== Formatter.dateNumber(patched.value.endDate, true);
    },
    set: (md) => {
        if (md === multipleDays.value) {
            return;
        }
        if (md) {
            const d = new Date(endDate.value);
            d.setDate(startDate.value.getDate() + (Math.max(2, type.value?.minimumDays || 2) - 1));
            endDate.value = d;
        } else {
            const d = new Date(endDate.value);
            d.setFullYear(startDate.value.getFullYear());
            d.setMonth(startDate.value.getMonth());
            d.setDate(startDate.value.getDate());
            endDate.value = d;
        }
    },
});

function getDefaultTypeId() {
    if (eventTypes.value.length) {
        return eventTypes.value[0].id;
    }

    return null;
}

/** What we replaced below, for when that type is available again: when the activity is no longer national for example. */
let replaced: { typeId: string; startDate: Date; endDate: Date; correctedEndDate: Date } | null = null;

// Auto correct invalid types
watchEffect(() => {
    const previous = replaced;
    if (previous && eventTypes.value.some(e => e.id === previous.typeId)) {
        replaced = null;
        const { startDate, endDate } = patched.value;
        const hasSameDates = startDate.getTime() === previous.startDate.getTime() && endDate.getTime() === previous.correctedEndDate.getTime();
        addPatch({ typeId: previous.typeId, ...(hasSameDates ? { endDate: previous.endDate } : {}) });
    }

    const t = type.value;
    if (!t) {
        const defaultTypeId = getDefaultTypeId();
        if (defaultTypeId) {
            const { typeId, startDate, endDate } = patched.value;
            if (typeId) {
                replaced ??= { typeId, startDate, endDate, correctedEndDate: endDate };
            }
            addPatch({ typeId: defaultTypeId });
        }

        return;
    }

    const isCorrected = !!replaced && patched.value.endDate.getTime() === replaced.correctedEndDate.getTime();
    if (t.minimumDays !== null && t.minimumDays > 1 && !multipleDays.value) {
        multipleDays.value = true;
    }

    if (t.maximumDays === 1 && multipleDays.value) {
        multipleDays.value = false;
    }
    if (replaced && isCorrected) {
        replaced.correctedEndDate = patched.value.endDate;
    }
});

const { locationFillCount, isUntouched } = props.fillTypeDefaults
    ? useFillEventTypeDefaults({ event: patched, organization: externalOrganization, hasAttendance, hasEventTypes, addPatch })
    : { locationFillCount: 0, isUntouched: () => false };

const name = computed({
    get: () => patched.value.name,
    set: name => addPatch({ name }),
});

const startDate = computed({
    get: () => patched.value.startDate,
    set: (startDate) => {
        const wasMultipleDays = multipleDays.value;
        addPatch({ startDate });

        if (!wasMultipleDays) {
            // Makse sure end date remains same date
            const d = new Date(endDate.value);
            d.setFullYear(startDate.getFullYear());
            d.setMonth(startDate.getMonth());
            d.setDate(startDate.getDate());
            endDate.value = d;
        }
    },
});

const periodProblem = useEventPeriodProblem(externalOrganization, startDate);

// Only an activity that already collects registrations breaks on this: its group has to move along
// with the start date
const periodProblemText = computed(() => {
    const problem = periodProblem.value;

    if (!problem || !patched.value.group) {
        return null;
    }

    if (problem.type === 'missing-period') {
        return $t('%Zra');
    }

    return $t('%Zr0', { period: problem.periodName });
});

const endDate = computed({
    get: () => patched.value.endDate,
    set: endDate => addPatch({ endDate }),
});

const minAge = computed({
    get: () => patched.value.meta.minAge,
    set: minAge => addPatch({
        meta: EventMeta.patch({
            minAge,
        }),
    }),
});

const maxAge = computed({
    get: () => patched.value.meta.maxAge,
    set: maxAge => addPatch({
        meta: EventMeta.patch({
            maxAge,
        }),
    }),
});

const typeId = computed({
    get: () => patched.value.typeId,
    set: (typeId) => {
        replaced = null;
        addPatch({ typeId });
    },
});

const organizationTagIds = computed({
    get: () => patched.value.meta.organizationTagIds,
    set: organizationTagIds =>
        addPatch({
            meta: EventMeta.patch({
                organizationTagIds: organizationTagIds as any,
            }),
        }),
});

const defaultAgeGroupIds = computed({
    get: () => patched.value.meta.defaultAgeGroupIds,
    set: defaultAgeGroupIds =>
        addPatch({
            meta: EventMeta.patch({
                defaultAgeGroupIds: defaultAgeGroupIds as any,
            }),
        }),
});

const groups = computed({
    get: () => patched.value.meta.groups,
    set: groups =>
        addPatch({
            meta: EventMeta.patch({
                groups: groups as any,
            }),
        }),
});

const location = computed({
    get: () => patched.value.meta.location,
    set: location =>
        addPatch({
            meta: EventMeta.patch({
                location,
            }),
        }),
});

const coverPhoto = computed({
    get: () => patched.value.meta.coverPhoto,
    set: coverPhoto =>
        addPatch({
            meta: EventMeta.patch({
                coverPhoto,
            }),
        }),
});

const locationName = computed({
    get: () => location.value?.name ?? '',
    set: (name) => {
        if (location.value) {
            addPatch({
                meta: EventMeta.patch({
                    location: EventLocation.patch({
                        name,
                    }),
                }),
            });
        }
    },
});

const locationAddress = computed({
    get: () => location.value?.address ?? null,
    set: (address) => {
        if (location.value) {
            addPatch({
                meta: EventMeta.patch({
                    location: EventLocation.patch({
                        address,
                    }),
                }),
            });
        }
    },
});

const auth = useAuth();
const canSetNationalActivity = computed(() => auth.platformPermissions?.hasAccessRightForSomeResourceOfType(PermissionsResourceType.OrganizationTags, AccessRight.EventWrite));
const isNationalActivity = computed({
    get: () => patched.value.organizationId === null,
    set: (isNationalActivity) => {
        if (isNationalActivity) {
            addPatch({
                organizationId: null,
            });
        } else {
            const organizationId = props.event.organizationId || organization.value?.id;

            if (!organizationId) {
                chooseOrganizer($t('%16W'), canSelectOrganization).catch(reportCaughtException('browser.components.edit_event_view'));
                return;
            }
            addPatch({
                organizationId,
            });
        }
    },
});

const description = computed({
    get: () => patched.value.meta.description,
    set: description => addPatch({
        meta: EventMeta.patch({
            description: TranslatedRichText.createPatch(patched.value.meta.description, description),
        }),
    }),
});

const visible = computed({
    get: () => patched.value.meta.visible,
    set: visible => addPatch({
        meta: EventMeta.patch({
            visible,
        }),
    }),
});

const allowNonMembers = computed({
    get: () => patched.value.meta.allowNonMembers,
    set: allowNonMembers => addPatch({
        meta: EventMeta.patch({
            allowNonMembers,
        }),
    }),
});

/**
 * An event of before attendance existed shows who is coming, so it still needs the default of the organization. Only the first
 * time, and never to show it again: that would overwrite the choice of someone.
 */
let needsDefaultVisibility = !props.fillTypeDefaults && !props.event.meta.attendanceEnabled;

const attendanceEnabled = computed({
    get: () => patched.value.meta.attendanceEnabled,
    set: (attendanceEnabled) => {
        const patch = EventMeta.patch({ attendanceEnabled });
        if (attendanceEnabled && needsDefaultVisibility && externalOrganization.value) {
            needsDefaultVisibility = false;
            if (!externalOrganization.value.meta.showAttendances) {
                patch.showAttendances = false;
            }
        }
        addPatch({ meta: patch });
    },
});

const attendanceByMembers = computed({
    get: () => patched.value.meta.attendanceByMembers,
    set: attendanceByMembers => addPatch({
        meta: EventMeta.patch({
            attendanceByMembers,
        }),
    }),
});

const attendanceDaysBefore = computed({
    get: () => patched.value.meta.attendanceDaysBefore,
    set: attendanceDaysBefore => addPatch({
        meta: EventMeta.patch({
            attendanceDaysBefore,
        }),
    }),
});

const showAttendances = computed({
    get: () => patched.value.meta.showAttendances,
    set: showAttendances => addPatch({
        meta: EventMeta.patch({
            showAttendances,
        }),
    }),
});

const needsCreateAccess = computed(() => props.isNew || patched.value.typeId !== props.event.typeId || patched.value.organizationId !== props.event.organizationId);
const hasGroupRestrictions = computed(() => !isNationalActivity.value && organization.value && !eventPermissions.canWriteAllGroupEvents() && !eventPermissions.canWriteEventResource(patched.value, { create: needsCreateAccess.value }));
const hasTagRestrictions = computed(() => isNationalActivity.value && !eventPermissions.canWriteAllTagEvents() && !eventPermissions.canWriteEventResource(patched.value));

watch(hasGroupRestrictions, (hasGroupRestrictions) => {
    if (hasGroupRestrictions) {
        if (groups.value === null) {
            addGroupsRestriction();
        }
    } else if (groups.value?.length === 0) {
        deleteGroupsRestriction();
    }
}, { immediate: true });

watch(hasTagRestrictions, (hasTagRestrictions) => {
    if (hasTagRestrictions) {
        if (organizationTagIds.value === null) {
            addTagRestriction();
        }
    } else if (organizationTagIds.value?.length === 0) {
        deleteTagRestriction();
    }
}, { immediate: true });

const isGroupEnabledOperator = computed(() => {
    if (!hasGroupRestrictions.value) {
        return undefined;
    }

    return eventPermissions.isGroupEnabledOperatorFactory();
});

const isTagEnabledPredicate = computed(() => {
    if (!hasTagRestrictions.value) {
        return undefined;
    }

    return eventPermissions.isTagEnabledPredicateFactory();
});

const canSelectOrganization = (o: Organization) => {
    const result = eventPermissions.canAdminEventForExternalOrganization(o);
    if (!result) {
        Toast.error($t('%CM'))
            .show();
        return false;
    }

    if (organization.value && o.id !== organization.value.id) {
        Toast.error($t('%CN'))
            .show();
        return false;
    }

    return true;
};

const resolutions = [
    ResolutionRequest.create({
        width: 1200,
    }),
    ResolutionRequest.create({
        width: 600,
    }),
    ResolutionRequest.create({
        width: 300,
    }),
    ResolutionRequest.create({
        width: 100,
    }),
];

function addAgeRestriction() {
    forceShowAge.value = true;
}

function addLocation() {
    location.value = EventLocation.create({});
}

function deleteLocation() {
    location.value = null;
}

function addDefaultAgeGroupRestriction() {
    defaultAgeGroupIds.value = [];
}

function addGroupsRestriction() {
    groups.value = [];
}

function deleteDefaultAgeGroupRestriction() {
    defaultAgeGroupIds.value = null;
}

function deleteGroupsRestriction() {
    groups.value = null;
}

function addTagRestriction() {
    organizationTagIds.value = [];
}

function deleteTagRestriction() {
    organizationTagIds.value = null;
}

async function save() {
    if (saving.value) {
        return;
    }

    errors.errorBox = null;

    saving.value = true;

    if (!await errors.validator.validate()) {
        saving.value = false;
        return;
    }

    try {
        // #region validate location
        if (isLocationRequired.value) {
            if (!location.value) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: $t('%vQ'),
                    field: 'event_required',
                });
            }
        }

        if (patched.value.meta.groups !== null && patched.value.meta.groups?.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: $t('%vR'),
            });
        }
        // #endregion

        const arr = new PatchableArray() as PatchableArrayAutoEncoder<Event>;

        if (props.isNew) {
            arr.addPut(patched.value);
        } else {
            arr.addPatch(patch.value);
        }

        const usesCreateAccess = needsCreateAccess.value;
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/events',
            body: arr,
            decoder: new ArrayDecoder(Event as Decoder<Event>),
        });

        Toast.success($t('%5F')).show();

        // Make sure original event is patched
        deepSetArray([props.event], response.data);

        if (usesCreateAccess && !isLoadingOrganization.value && !context.value.auth.canWriteEventForOrganization(props.event, externalOrganization.value)) {
            // The server gave the author access to the event
            await context.value.fetchUser().catch(reportCaughtException('browser.components.edit_event_view'));
        }

        props.callback?.();

        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

async function deleteMe() {
    if (saving.value || deleting.value) {
        return;
    }

    const confirmationCode = name.value.toString();

    await present({
        components: [
            AsyncComponent(() => import('../views/DeleteView.vue'), {
                title: $t('%6L'),
                description: $t('%6M'),
                confirmationTitle: $t('%6N'),
                confirmationPlaceholder: $t('%6O'),
                confirmationCode,
                checkboxText: $t('%6P'),
                onDelete: async () => {
                    deleting.value = true;

                    try {
                        const arr = new PatchableArray() as PatchableArrayAutoEncoder<Event>;
                        arr.addDelete(props.event.id);

                        await context.value.authenticatedServer.request({
                            method: 'PATCH',
                            path: '/events',
                            body: arr,
                            decoder: new ArrayDecoder(Event as Decoder<Event>),
                        });

                        GlobalEventBus.sendEvent('event-deleted', props.event).catch(reportCaughtException('browser.application.event_listener'));

                        Toast.success($t('%4G')).show();
                        props.callback?.();
                        await pop({ force: true });
                    } catch (e) {
                        errors.errorBox = new ErrorBox(e);
                    }
                    deleting.value = false;

                    return true;
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

const shouldNavigateAway = async () => {
    if (!hasChanges.value || isUntouched(props.event)) {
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
