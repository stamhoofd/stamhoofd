<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <STView v-if="keys" :title="$t('Beveiligingssleutels')" :description="$t('Met een beveiligingssleutel wordt gevoelige data versleuteld bewaard. Alleen wie een sleutel heeft, kan die data openen. Dit kan een hardware key of een passkey zijn.')" data-testid="security-keys-view">
            <STSection>
                <STMessageBox v-if="keys.length === 0" data-testid="no-security-keys">
                    {{ $t('Er is nog geen beveiligingssleutel. Zolang er geen is, kan er niets versleuteld bewaard worden.') }}
                </STMessageBox>

                <STList>
                    <STListItem v-for="key of keys" :key="key.id" class="left-center" data-testid="security-key-item" :data-type="key.type" :data-pending="key.isPending">
                        <template #left>
                            <STThumbnail size="large" :icon="getIcon(key)" :variant="key.isPending ? 'warning' : 'success'" :badge="key.isPending ? 'clock' : 'success'" :badge-variant="key.isPending ? 'warning' : 'success'" />
                        </template>
                        <STTableRowTitle :title="key.name" />
                        <STSecondaryText :label="getDetails(key)" />
                    </STListItem>
                    <STListItem selectable class="left-center" data-testid="add-security-key" @click="add">
                        <template #left>
                            <STThumbnail size="large" icon="key" badge="add" />
                        </template>
                        <STTableRowTitle :title="$t('Beveiligingssleutel toevoegen')" />
                    </STListItem>
                </STList>
            </STSection>

            <!-- Until an active key can approve a new one, a level only has its first key -->
            <STDialog v-model:open="showingApprovalNotAvailable" :title="$t('Een extra beveiligingssleutel toevoegen kan nog niet')" data-testid="security-key-approval-not-available">
                <STSecondaryText :label="$t('Er is al een actieve beveiligingssleutel. Een extra sleutel moet goedgekeurd worden met een actieve sleutel, en dat is nog niet beschikbaar.')" />
                <template #actions>
                    <STButton data-testid="close-security-key-approval-not-available" @click="showingApprovalNotAvailable = false">
                        {{ $t('Sluiten') }}
                    </STButton>
                </template>
            </STDialog>
        </STView>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { EncryptionKey, EncryptionKeyType } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSection from '@stamhoofd/ui/layout/STSection.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STDialog from '@stamhoofd/ui/overlays/STDialog.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import { onMounted, ref } from 'vue';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const present = usePresent();

/**
 * The keys of the organization in scope, or of the platform when there is none: that follows from
 * the server of the session. Null until they are loaded.
 */
const keys = ref<EncryptionKey[] | null>(null);
const showingApprovalNotAvailable = ref(false);

onMounted(async () => {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/encryption-keys',
            decoder: new ArrayDecoder(EncryptionKey as Decoder<EncryptionKey>),
            owner,
        });
        keys.value = response.data;
    } catch (e) {
        if (!Request.isAbortError(e)) {
            errors.errorBox = new ErrorBox(e);
        }
    }
});

function getIcon(key: EncryptionKey) {
    return key.type === EncryptionKeyType.HardwareKey ? 'security-key' : 'key';
}

function getDetails(key: EncryptionKey) {
    const date = Formatter.dateTime(key.createdAt, false, true);
    const user = key.createdBy?.name || key.createdBy?.email;
    const added = user ? $t('Toegevoegd door {name} op {date}', { name: user, date }) : $t('Toegevoegd op {date}', { date });

    if (key.isPending) {
        return added + '\n' + $t('Wacht op goedkeuring met een andere sleutel');
    }
    return added;
}

async function add() {
    // The server refuses a second key (encryption_key_approval_not_available) until an active key
    // can approve it: remove this check and the dialog once that exists.
    if (keys.value?.some(key => !key.isPending)) {
        showingApprovalNotAvailable.value = true;
        return;
    }

    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./AddSecurityKeyView.vue'), {
                    onAdded: (key: EncryptionKey) => {
                        keys.value = [...(keys.value ?? []), key];
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}
</script>
