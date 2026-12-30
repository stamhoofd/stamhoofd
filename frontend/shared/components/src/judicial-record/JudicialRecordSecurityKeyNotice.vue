<template>
    <STMessageBox variant="warning" data-testid="judicial-record-security-key-notice">
        {{ $t('Uittreksels worden versleuteld bewaard. Daarvoor is eerst een beveiligingssleutel nodig: alleen wie een sleutel heeft, kan de uittreksels openen en beoordelen.') }}
        <template v-if="!canAdd">
            {{ $t('Vraag een hoofdbeheerder om een beveiligingssleutel toe te voegen.') }}
        </template>
        <template v-if="canAdd" #button>
            <STButton variant="outline" size="small" data-testid="judicial-record-add-security-key" @click="emit('add')">
                {{ $t('Sleutel toevoegen') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script setup lang="ts">
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { computed } from 'vue';

import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';

/** Shown instead of a dead end while there is no security key (see `useHasSecurityKey`). */
const emit = defineEmits<{ add: [] }>();

const auth = useAuth();
const organization = useOrganization();

/** On a platform the key has to be one of the platform, which is only added outside of an organization. */
const canAdd = computed(() => auth.hasFullAccess() && (STAMHOOFD.userMode === 'organization' || !organization.value));
</script>
