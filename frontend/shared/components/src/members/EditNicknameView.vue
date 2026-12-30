<template>
    <SaveView :title="$t('Bijnaam')" :loading="saving" :disabled="!hasChanges" data-testid="edit-nickname-view" @save="save">
        <STTitle>{{ $t('Bijnaam van {name}', { name: firstName }) }}</STTitle>
        <STSecondaryText :label="$t('Andere leden zien deze naam in plaats van de voornaam, bijvoorbeeld bij aanwezigheden. Initialen mogen ook.')" />
        <STErrorsDefault :error-box="errors.errorBox" />
        <STInputBox v-slot="{ id }" class="nickname" width="full" :label="$t('Bijnaam (optioneel)')">
            <STInput :id="id" v-model="nickname" autocomplete="off" :placeholder="firstName" data-testid="nickname-input" />
        </STInputBox>
    </SaveView>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import SaveView from '#navigation/SaveView.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePop } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';
import { MemberDetails } from '@stamhoofd/structures';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import { usePatchMemberDetails } from './hooks/usePatchMemberDetails.ts';

const props = defineProps<{
    member: PlatformMember;
}>();

const pop = usePop();
const errors = useErrors();
const patchDetails = usePatchMemberDetails();
const { firstName, nickname: saved } = props.member.patchedMember.details;
const nickname = ref(saved ?? '');
const saving = ref(false);
const value = computed(() => nickname.value.trim() || null);
const hasChanges = computed(() => value.value !== saved);

async function save() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;
    try {
        await patchDetails(props.member, MemberDetails.patch({ nickname: value.value }));
        await pop({ force: true });
    } catch (error) {
        errors.errorBox = new ErrorBox(error);
    }
    saving.value = false;
}

defineExpose({
    shouldNavigateAway: async () => !hasChanges.value || await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    }),
});
</script>

<style scoped lang="scss">
.nickname {
    margin-top: 15px;
}
</style>
