<template>
    <div class="st-view attendance-visibility-view" :style="bottomSheetStyle" data-testid="attendance-visibility-view">
        <STNavigationBar :title="title" :disable-dismiss="!!bottomSheet" />
        <main>
            <STTitle :level="2" size="large">
                {{ title }}
            </STTitle>
            <STSecondaryText :label="description" />
            <STErrorsDefault :error-box="errors.errorBox" />
            <STInputBox width="full" class="field" :label="onlyPicture ? $t('Weergave voor andere deelnemers') : $t('Weergave voor andere leden')">
                <template v-if="canChangePicture" #right>
                    <ProfilePictureButton v-slot="{ hoverIcon, loading }" :image="picture" :save="setPicture" :validator="errors.validator" menu>
                        <span class="upload">
                            <STSpinner v-if="loading" />
                            <STIcon v-else :name="hoverIcon" size="medium" />
                        </span>
                    </ProfilePictureButton>
                </template>
                <template #default="{ id }">
                    <STInput :id="id" v-model="nickname" autocomplete="off" :placeholder="name" data-testid="attendance-nickname-input">
                        <template v-if="canChangePicture" #actions>
                            <AttendanceThumbnail class="preview" :person="preview" />
                        </template>
                    </STInput>
                    <STSecondaryText class="explanation" :label="isSelf ? $t('Je kan een bijnaam of initialen invullen. Anders tonen we je voornaam.') : $t('Je kan een bijnaam of initialen invullen. Anders tonen we {name}.', { name })" />
                </template>
            </STInputBox>
            <div class="buttons">
                <STButton v-for="choice of choices" :key="choice.id" :variant="choice.id === primaryChoice ? 'primary' : 'secondary'" width="full" :loading="saving === choice.id" :disabled="saving !== null" :data-testid="'attendance-' + choice.id" @click="save(choice)">
                    {{ choice.name }}
                </STButton>
            </div>
        </main>
    </div>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import ProfilePictureButton from '#images/ProfilePictureButton.vue';
import { usePlatformFamilyManager } from '#members/PlatformFamilyManager.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePop } from '@stamhoofd/browser-navigation';
import type { Image, PlatformMember } from '@stamhoofd/structures';
import { BooleanStatus } from '@stamhoofd/structures';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSpinner from '@stamhoofd/ui/feedback/STSpinner.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STNavigationBar from '@stamhoofd/ui/navigation/STNavigationBar.vue';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import AttendanceThumbnail from './AttendanceThumbnail.vue';

type Choice = { id: 'picture' | 'name' | 'anonymous'; name: string; visible: boolean };

/**
 * Asks whether other members can see a member, and how. Opens with the first answer, and again after an administrator
 * chose another picture. Members can also open it themselves to change their choice. Closing it without a choice changes nothing, and asks again with the next answer.
 */
const props = defineProps<{
    member: PlatformMember;
    /** The details of the member can be older than this */
    attendance: OwnAttendance;
    canChangePicture: boolean;
    /** The user opened this to change an earlier choice */
    isEditing?: boolean;
    onSaved: () => Promise<void>;
}>();

const pop = usePop();
const errors = useErrors();
const manager = usePlatformFamilyManager();
const bottomSheetStyle = useBottomSheetViewStyle();
const bottomSheet = useBottomSheet();

const { firstName: name, nickname: savedNickname } = props.member.member.details;
const { isSelf, picture: savedPicture } = props.attendance;
/** Only the picture is new. Someone who opens it to change their choice still gets all choices. */
const onlyPicture = props.attendance.needsPictureConsent && !props.isEditing;
const nickname = ref(savedNickname ?? '');
const picture = ref(savedPicture) as Ref<Image | null>;
/** How other members see the picture, or the initial without one */
const preview = computed(() => ({ name: nickname.value.trim() || name, picture: picture.value }));
/** The choice that is being saved */
const saving = ref<Choice['id'] | null>(null);

const title = onlyPicture
    ? (isSelf ? $t('Mogen andere deelnemers je nieuwe profielfoto zien?') : $t('Mogen andere deelnemers de nieuwe profielfoto zien?'))
    : (isSelf ? $t('Mogen andere leden zien of je komt?') : $t('Mogen andere leden zien of {name} komt?', { name }));
const description = onlyPicture
    ? $t('Er is een nieuwe profielfoto ingesteld. Andere deelnemers zien die pas als jij dat goedvindt. Je kan dit later nog wijzigen.')
    : (isSelf
            ? $t('Ze zien dan je antwoord en wat je hieronder kiest. Nooit je familienaam of een reden. Je keuze geldt voor alle activiteiten en kan je later nog wijzigen.')
            : $t('Ze zien dan het antwoord en wat je hieronder kiest. Nooit de familienaam of een reden. Je keuze geldt voor alle activiteiten en kan je later nog wijzigen.'));

const choices = computed<Choice[]>(() => {
    if (onlyPicture) {
        return [
            ...(picture.value ? [{ id: 'picture' as const, name: isSelf ? $t('Ja, toon mijn foto') : $t('Ja, toon de foto'), visible: true }] : []),
            { id: 'name', name: isSelf ? $t('Nee, toon enkel mijn naam') : $t('Nee, toon enkel de naam'), visible: true },
        ];
    }
    return [
        ...(picture.value ? [{ id: 'picture' as const, name: $t('Ja, met profielfoto'), visible: true }] : []),
        { id: 'name', name: picture.value ? $t('Ja, zonder profielfoto') : $t('Ja, dat mag'), visible: true },
        { id: 'anonymous', name: $t('Nee, blijf anoniem'), visible: false },
    ];
});
/** The current choice when changing it, and otherwise the first one */
const primaryChoice = computed(() => {
    const { showInAttendances } = props.attendance;
    if (onlyPicture || showInAttendances === null) {
        return choices.value[0].id;
    }
    if (!showInAttendances) {
        return 'anonymous';
    }
    return picture.value && (picture.value.id !== savedPicture?.id || props.member.member.details.pictureConsent) ? 'picture' : 'name';
});
const hasChanges = computed(() => nickname.value !== (savedNickname ?? '') || picture.value?.id !== savedPicture?.id);

function setPicture(image: Image | null) {
    picture.value = image;
}

async function save({ id, visible }: Choice) {
    if (saving.value !== null) {
        return;
    }
    saving.value = id;
    errors.errorBox = null;
    try {
        // Waits for the picture
        if (await errors.validator.validate()) {
            const clone = props.member.clone();
            clone.addDetailsPatch({
                showInAttendances: BooleanStatus.create({ value: visible }),
                ...(nickname.value !== (savedNickname ?? '') ? { nickname: nickname.value.trim() || null } : {}),
                ...(picture.value?.id !== savedPicture?.id ? { profilePicture: picture.value } : {}),
                ...(picture.value && visible
                    ? { profilePictureConsent: ProfilePictureConsent.create({ pictureId: picture.value.id, value: id === 'picture' }) }
                    : {}),
            });
            await manager.save([clone]);
            props.member.family.copyFromClone(clone.family);
            await props.onSaved();
            await pop({ force: true });
        }
    } catch (error) {
        errors.errorBox = new ErrorBox(error);
    }
    saving.value = null;
}

defineExpose({
    shouldNavigateAway: async () => !hasChanges.value || await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    }),
});
</script>

<style scoped lang="scss">
.attendance-visibility-view {
    // The buttons are the end of the content: as much space below them as beside them
    --st-vertical-padding: var(--st-horizontal-padding);
}

.field {
    margin: 6px 0 14px;
}

.upload {
    display: block;
    // Easier to tap, without moving what is around it
    padding: 12px;
    margin: -12px;
}

.preview {
    // As high as the field allows
    --block-width: 28px;
}

.explanation {
    margin-top: 6px;
}

.buttons {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
</style>
