<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Deze instellingen gelden voor alle activiteiten waarbij leden laten weten of ze komen.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STCheckboxListItem v-model="showAttendances" :title="$t('Leden zien van elkaar wie er komt')" :description="$t('Naam, foto en antwoord. Een reden zien enkel beheerders.')" data-testid="show-attendances" />
            <STCheckboxListItem v-model="attendanceMaybe" :title="$t(`Leden kunnen 'misschien' antwoorden`)" :description="$t('Zonder deze optie kiezen leden enkel of ze komen of niet.')" data-testid="attendance-maybe" />
        </STList>
    </SaveView>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import SaveView from '#navigation/SaveView.vue';
import { usePatchOrganization } from '#organizations/usePatchOrganization.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePop } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Organization } from '@stamhoofd/structures';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';

const title = $t('Aanwezigheden');
const organization = useRequiredOrganization();
const patchOrganization = usePatchOrganization();
const pop = usePop();
const errors = useErrors();
const saving = ref(false);
const { patch, patched, addPatch, hasChanges } = usePatch(computed(() => organization.value.meta));

const showAttendances = computed({
    get: () => patched.value.showAttendances,
    set: showAttendances => addPatch({ showAttendances }),
});

const attendanceMaybe = computed({
    get: () => patched.value.attendanceMaybe,
    set: attendanceMaybe => addPatch({ attendanceMaybe }),
});

async function save() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        await patchOrganization(Organization.patch({ meta: patch.value }), { cancelOnUnmount: false });
        new Toast($t('%HA'), 'success green').show();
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

defineExpose({ shouldNavigateAway });
</script>
