<template>
    <div class="st-view" :style="bottomSheetStyle" data-testid="attendance-visibility-view">
        <STNavigationBar v-if="bottomSheet" :title="title" disable-dismiss />
        <main>
            <STTitle :level="2" size="large">
                {{ title }}
            </STTitle>
            <STSecondaryText
                :label="isSelf
                    ? $t('Ze zien dan je antwoord en wat je hieronder kiest. Nooit je familienaam of een reden. Je kan dit later aanpassen bij je gegevens.')
                    : $t('Ze zien dan het antwoord en wat je hieronder kiest. Nooit de familienaam of een reden. Je kan dit later aanpassen bij de gegevens van {name}.', { name })"
            />
            <STErrorsDefault :error-box="errors.errorBox" />
            <div class="fields">
                <ProfilePictureInput v-if="canChangePicture" v-model="picture" class="picture" :validator="errors.validator" />
                <STInputBox v-slot="{ id }" class="nickname" width="full" :label="$t('Bijnaam (optioneel)')">
                    <STInput :id="id" v-model="nickname" autocomplete="off" :placeholder="name" data-testid="attendance-nickname-input" />
                    <STSecondaryText class="explanation" :label="$t('Zonder bijnaam tonen we {name}.', { name })" />
                </STInputBox>
            </div>
            <STButton variant="primary" width="full" :loading="saving === true" :disabled="saving !== null" data-testid="attendance-visible" @click="save(true)">
                {{ $t('Ja, dat mag') }}
            </STButton>
            <STButton class="anonymous" variant="secondary" width="full" :loading="saving === false" :disabled="saving !== null" data-testid="attendance-anonymous" @click="save(false)">
                {{ $t('Nee, blijf anoniem') }}
            </STButton>
        </main>
    </div>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import ProfilePictureInput from '#inputs/ProfilePictureInput.vue';
import { usePlatformFamilyManager } from '#members/PlatformFamilyManager.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePop } from '@stamhoofd/browser-navigation';
import type { Image, PlatformMember } from '@stamhoofd/structures';
import { BooleanStatus } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STNavigationBar from '@stamhoofd/ui/navigation/STNavigationBar.vue';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';

/**
 * Asks whether other members can see a member, and how. Opens once per member, with the first answer. Closing it without a
 * choice keeps the member anonymous, and asks again with the next answer.
 */
const props = defineProps<{
    member: PlatformMember;
    isSelf: boolean;
    canChangePicture: boolean;
    onSaved: () => Promise<void>;
}>();

const pop = usePop();
const errors = useErrors();
const manager = usePlatformFamilyManager();
const bottomSheetStyle = useBottomSheetViewStyle();
const bottomSheet = useBottomSheet();

const { firstName: name, nickname: savedNickname, profilePicture: savedPicture } = props.member.member.details;
const nickname = ref(savedNickname ?? '');
const picture = ref(savedPicture) as Ref<Image | null>;
/** The choice that is being saved */
const saving = ref<boolean | null>(null);
const title = computed(() => props.isSelf ? $t('Mogen andere leden zien of je komt?') : $t('Mogen andere leden zien of {name} komt?', { name }));
const hasChanges = computed(() => nickname.value !== (savedNickname ?? '') || picture.value?.id !== savedPicture?.id);

async function save(visible: boolean) {
    if (saving.value !== null) {
        return;
    }
    saving.value = visible;
    errors.errorBox = null;
    try {
        // Waits for the picture
        if (await errors.validator.validate()) {
            const clone = props.member.clone();
            clone.addDetailsPatch({
                showInAttendances: BooleanStatus.create({ value: visible }),
                nickname: nickname.value.trim() || null,
                ...(picture.value?.id !== savedPicture?.id ? { profilePicture: picture.value } : {}),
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
.fields {
    display: flex;
    gap: 15px;
    margin: 6px 0 14px;

    > .picture {
        flex: none;
    }

    > .nickname {
        flex: 1;
        min-width: 0;
    }
}

.explanation {
    margin-top: 6px;
}

.anonymous {
    margin-top: 8px;
}
</style>
