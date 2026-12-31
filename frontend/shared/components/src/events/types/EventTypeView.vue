<template>
    <SaveView :title="title" :loading="saving" :deleting="deleting" :disabled="!hasChanges" @save="save" v-on="canDelete ? { delete: deleteMe } : {}">
        <STTitle>{{ title }}</STTitle>
        <STSecondaryText v-if="isBuiltIn && type.description" class="intro" :label="type.description" />

        <STErrorsDefault :error-box="errors.errorBox" />

        <IconInput v-if="isBuiltIn" v-model="icon" v-model:color="color" :default-look="platformLook" :validator="errors.validator" />
        <template v-else>
            <IconNameInput v-model:name="name" v-model:icon="icon" v-model:color="color" :default-look="defaultEventTypeLook" :placeholder="$t('Bv. repetitie')" :error-box="errors.errorBox" :validator="errors.validator" />
            <STInputBox v-slot="{ id, describedBy }" class="max" :title="$t('%6o')" error-fields="description" :error-box="errors.errorBox">
                <STTextarea :id="id" v-model="description" :aria-describedby="describedBy" :placeholder="$t('Optioneel. Leg uit wanneer je dit type gebruikt.')" data-testid="event-type-description" />
            </STInputBox>
        </template>

        <!-- Roles refer to the id of the type, so it has to exist first -->
        <template v-if="!isNew">
            <STSeparator />
            <STList>
                <STListItem selectable data-testid="event-type-access" @click="openAccess">
                    <template #left>
                        <STIcon name="key" />
                    </template>
                    <STListItemTitle :title="$t('%Ld')" />
                    <STSecondaryText :label="$t('Bepaal welke beheerders activiteiten van dit type kunnen aanmaken, zien en bewerken.')" />
                    <template #right>
                        <STListItemArrow />
                    </template>
                </STListItem>
            </STList>
        </template>
        <STSecondaryText v-else :label="$t('Welke beheerders ermee kunnen werken, stel je in na het opslaan.')" />

        <STSeparator />
        <STTitle :level="2">
            {{ $t('%a59') }}
        </STTitle>
        <STSecondaryText class="intro" :label="$t('Dit vullen we al in bij een nieuwe activiteit van dit type. Je kan het daar nog aanpassen.')" />
        <STList>
            <STCheckboxListItem v-model="visible" :title="$t('%7U')" data-testid="visible" />
            <template v-if="hasAttendance">
                <STCheckboxListItem v-model="attendanceEnabled" :title="$t('Aanwezigheden bijhouden')" data-testid="attendance-enabled" />
                <AttendanceByMembersListItem v-if="attendanceEnabled && visible" v-model="attendanceByMembers" v-model:days-before="attendanceDaysBefore" />
                <STCheckboxListItem v-else-if="attendanceEnabled" :model-value="false" disabled :title="$t('Leden kunnen vooraf laten weten of ze komen')" :description="$t('Kan enkel als de activiteit zichtbaar is in de kalender.')" />
            </template>
        </STList>

        <JumpToContainer :visible="!!location">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('%8a') }}
                <template #actions>
                    <STButton variant="icon" icon="trash" :label="$t('Locatie verwijderen')" data-testid="delete-location" @click="location = null" />
                </template>
            </STTitle>
            <STInputBox v-slot="{ id, describedBy }" :title="$t('%7L')" error-fields="location.name" :error-box="errors.errorBox">
                <STInput :id="id" v-model="locationName" :aria-describedby="describedBy" autocomplete="off" :placeholder="$t('%U5')" data-testid="location-name" />
            </STInputBox>
            <AddressInput v-model="locationAddress" :title="$t('%U6')" :nullable="true" :required="false" :validator="errors.validator" />
        </JumpToContainer>

        <template v-if="!location">
            <STSeparator />
            <STList>
                <STListItem selectable data-testid="add-location" @click="location = EventLocation.create({})">
                    <template #left>
                        <STIcon name="location" />
                    </template>
                    <STListItemTitle :title="$t('%4S')" />
                </STListItem>
            </STList>
        </template>
    </SaveView>
</template>

<script setup lang="ts">
import { usePlatform } from '#hooks/usePlatform.ts';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import AttendanceByMembersListItem from '#attendance/AttendanceByMembersListItem.vue';
import JumpToContainer from '#containers/JumpToContainer.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useValidation } from '#errors/useValidation.ts';
import { useContext } from '#hooks/useContext.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import AddressInput from '#inputs/AddressInput.vue';
import IconInput from '#inputs/IconInput.vue';
import IconNameInput from '#inputs/IconNameInput.vue';
import STInputBox from '#inputs/STInputBox.vue';
import SaveView from '#navigation/SaveView.vue';
import { usePatchOrganization } from '#organizations/usePatchOrganization.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePop, usePresent } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { OrganizationEventType } from '@stamhoofd/structures';
import { EventLocation, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import { EventTypeDefaults, PlatformEventTypeSettings } from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STTextarea from '@stamhoofd/ui/inputs/STTextarea.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import { defaultEventTypeLook, getEventTypeLook } from './eventTypeLook';

const props = defineProps<{
    /** A built-in type is also passed as a type of the organization, with the defaults the organization chose for it. */
    type: OrganizationEventType;
    isNew: boolean;
    /** The organization only chooses the icon, the defaults and the access of a built-in type */
    isBuiltIn: boolean;
}>();

const context = useContext();
const organization = useRequiredOrganization();
const patchOrganization = usePatchOrganization();
const pop = usePop();
const present = usePresent();
const errors = useErrors();
const saving = ref(false);
const deleting = ref(false);
const hasAttendance = useFeatureFlag()(attendanceFeatureFlag);
const { patch, patched, addPatch, hasChanges } = usePatch(props.type);

const title = props.isBuiltIn ? props.type.name : (props.isNew ? $t('Nieuw type') : $t('Type bewerken'));

// Outside of a platform, every activity has a type of the organization
const canDelete = computed(() => !props.isNew && !props.isBuiltIn && (STAMHOOFD.userMode === 'platform' || organization.value.meta.eventTypes.length > 1));

const name = computed({
    get: () => patched.value.name,
    set: name => addPatch({ name }),
});

const description = computed({
    get: () => patched.value.description,
    set: description => addPatch({ description }),
});

const platform = usePlatform();
/** Without an own icon, a built-in type has the one of the platform */
const platformLook = computed(() => {
    const type = platform.value.config.eventTypes.find(t => t.id === props.type.id);
    return type ? getEventTypeLook(type) : defaultEventTypeLook;
});

const icon = computed({
    get: () => patched.value.icon,
    set: icon => addPatch({ icon }),
});

const color = computed({
    get: () => patched.value.color,
    set: color => addPatch({ color }),
});

const attendanceEnabled = computed({
    get: () => patched.value.defaults.attendanceEnabled,
    set: attendanceEnabled => addPatch({ defaults: EventTypeDefaults.patch({ attendanceEnabled }) }),
});

const attendanceByMembers = computed({
    get: () => patched.value.defaults.attendanceByMembers,
    set: attendanceByMembers => addPatch({ defaults: EventTypeDefaults.patch({ attendanceByMembers }) }),
});

const attendanceDaysBefore = computed({
    get: () => patched.value.defaults.attendanceDaysBefore,
    set: attendanceDaysBefore => addPatch({ defaults: EventTypeDefaults.patch({ attendanceDaysBefore }) }),
});

const visible = computed({
    get: () => patched.value.defaults.visible,
    set: visible => addPatch({ defaults: EventTypeDefaults.patch({ visible }) }),
});

const location = computed({
    get: () => patched.value.defaults.location,
    set: location => addPatch({ defaults: EventTypeDefaults.patch({ location }) }),
});

const locationName = computed({
    get: () => location.value?.name ?? '',
    set: name => patchLocation({ name }),
});

const locationAddress = computed({
    get: () => location.value?.address ?? null,
    set: address => patchLocation({ address }),
});

function patchLocation(data: Partial<Pick<EventLocation, 'name' | 'address'>>) {
    if (location.value) {
        location.value = EventLocation.create({ ...location.value, ...data });
    }
}

useValidation(errors.validator, () => {
    if (!props.isBuiltIn && name.value.trim().length === 0) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            message: 'Missing name for event type',
            human: $t('Vul een naam in voor dit type'),
            field: 'name',
        }));
        return false;
    }
    return true;
});

function openAccess() {
    present({
        components: [
            AsyncComponent(() => import('#admins/EditResourceRolesView.vue'), {
                description: hasAttendance
                    ? $t('Kies hier welke beheerdersrollen activiteiten van het type ‘{type}’ kunnen aanmaken, zien en bewerken. Om aanwezigheden op te nemen, heeft een beheerdersrol ook toegang tot de leden nodig.', { type: props.type.name })
                    : $t('Kies hier welke beheerdersrollen activiteiten van het type ‘{type}’ kunnen aanmaken, zien en bewerken.', { type: props.type.name }),
                resource: {
                    id: props.type.id,
                    name: props.type.name,
                    type: PermissionsResourceType.EventTypes,
                },
                configurableAccessRights: [AccessRight.EventWrite],
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function hasBuiltInSettings() {
    return organization.value.meta.platformEventTypes.some(t => t.id === props.type.id);
}

function createMetaPatch() {
    const meta = OrganizationMetaData.patch({});

    if (props.isBuiltIn) {
        const settings = PlatformEventTypeSettings.patch({ id: props.type.id, icon: patch.value.icon, color: patch.value.color, defaults: patch.value.defaults });
        if (hasBuiltInSettings()) {
            meta.platformEventTypes.addPatch(settings);
        } else {
            meta.platformEventTypes.addPut(PlatformEventTypeSettings.create({ id: props.type.id }).patch(settings));
        }
    } else if (props.isNew) {
        meta.eventTypes.addPut(patched.value);
    } else {
        meta.eventTypes.addPatch(patch.value);
    }
    return meta;
}

async function save() {
    if (saving.value || deleting.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        if (await errors.validator.validate()) {
            if (location.value && !location.value.name.trim() && !location.value.address) {
                // Added, but nothing filled in
                location.value = null;
            }
            if (props.isBuiltIn && !hasBuiltInSettings()) {
                // Another administrator can have added them since, and adding them again would replace those
                await context.value.fetchOrganization(false);
            }
            await patchOrganization(Organization.patch({ meta: createMetaPatch() }), { cancelOnUnmount: false });
            new Toast($t('%HA'), 'success green').show();
            await pop({ force: true });
        }
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    saving.value = false;
}

async function deleteMe() {
    if (saving.value || deleting.value) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%Zmp', { name: props.type.name }),
        icon: 'trash',
        description: $t('Bestaande activiteiten blijven bestaan, maar tonen dan ‘Verwijderd type’. Je kan het niet meer kiezen voor nieuwe activiteiten.'),
        confirmText: $t('%CJ'),
        destructive: true,
    })) {
        return;
    }

    deleting.value = true;
    errors.errorBox = null;

    try {
        const meta = OrganizationMetaData.patch({});
        meta.eventTypes.addDelete(props.type.id);
        await patchOrganization(Organization.patch({ meta }), { cancelOnUnmount: false });
        new Toast($t('%HA'), 'success green').show();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    deleting.value = false;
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

defineExpose({ shouldNavigateAway });
</script>

<style scoped lang="scss">
.intro {
    margin-bottom: 16px;
}
</style>
