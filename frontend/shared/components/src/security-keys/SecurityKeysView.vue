<template>
    <LoadingViewTransition :error-box="keys ? null : errors.errorBox">
        <STView v-if="keys" :title="$t('Beveiligingssleutels')" data-testid="security-keys-view">
            <STErrorsDefault />
            <STMessageBox v-if="keys.length === 0" data-testid="no-security-keys">
                {{ $t('Er is nog geen beveiligingssleutel. Zolang er geen is, kan er geen gevoelige data versleuteld bewaard worden. Een beveiligingssleutel is een hardware key of een passkey. Alleen wie een sleutel heeft, kan de data openen.') }}
            </STMessageBox>
            <STMessageBox v-else-if="keys.some(key => key.isPending)" variant="warning" data-testid="pending-security-keys">
                {{ $t('Een nieuwe sleutel kan pas data openen nadat hij goedgekeurd is met een sleutel die al actief is. Heb je er zelf geen? Vraag het aan een hoofdbeheerder die er wel een heeft.') }}
            </STMessageBox>
            <STMessageBox v-else-if="keys.length === 1" data-testid="single-security-key">
                {{ $t('Er is maar één beveiligingssleutel. Voeg er nog een toe als reserve: zonder sleutel kan je de data niet meer openen.') }}
            </STMessageBox>
            <STSecondaryText v-else :label="$t('Met een beveiligingssleutel wordt gevoelige data versleuteld bewaard. Alleen wie een sleutel heeft, kan die data openen. Dit kan een hardware key of een passkey zijn.')" />

            <STList>
                <STListItem v-for="key of keys" :key="key.id" class="left-center" data-testid="security-key-item" :data-type="key.type" :data-pending="key.isPending">
                    <template #left>
                        <STThumbnail size="large" :icon="getIcon(key)" :variant="key.isPending ? 'warning' : 'success'" :badge="key.isPending ? 'clock' : 'success'" :badge-variant="key.isPending ? 'warning' : 'success'" />
                    </template>
                    <STTableRowTitle :title="key.name" />
                    <STSecondaryText :label="getDetails(key)" />
                    <template v-if="key.isPending" #right>
                        <STButton variant="outline" size="small" :loading="approvingId === key.id" :disabled="approvingId !== null" data-testid="approve-security-key" @click="approve(key)">
                            {{ $t('Goedkeuren') }}
                        </STButton>
                    </template>
                </STListItem>
                <STListItem selectable class="left-center" data-testid="add-security-key" @click="add">
                    <template #left>
                        <STThumbnail size="large" icon="key" badge="add" />
                    </template>
                    <STTableRowTitle :title="$t('Beveiligingssleutel toevoegen')" />
                </STListItem>
            </STList>
        </STView>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useApproveSecurityKey } from '@stamhoofd/frontend-security-keys/useApproveSecurityKey.ts';
import { EncryptionKey, EncryptionKeyType } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import { onMounted, ref } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const present = usePresent();
const approveSecurityKey = useApproveSecurityKey(useFreshAction());

/**
 * The keys of the organization in scope, or of the platform when there is none: that follows from
 * the server of the session. Null until they are loaded.
 */
const keys = ref<EncryptionKey[] | null>(null);

/** The pending key that is being approved. */
const approvingId = ref<string | null>(null);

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
        return added + '\n' + $t('Wacht op goedkeuring');
    }
    return added;
}

async function approve(key: EncryptionKey) {
    if (approvingId.value) {
        return;
    }
    errors.clear();

    const user = key.createdBy?.name || key.createdBy?.email;
    const confirmed = await CenteredMessage.confirm({
        title: $t('Beveiligingssleutel ‘{name}’ goedkeuren?', { name: key.name }),
        description: (user
            ? $t('{name} voegde deze sleutel toe. Keur hem alleen goed als je zeker bent dat dat klopt: wie deze sleutel heeft, kan alle versleutelde data openen.', { name: user })
            : $t('Keur deze sleutel alleen goed als je weet van wie hij is: wie deze sleutel heeft, kan alle versleutelde data openen.')
        ) + ' ' + $t('Gebruik daarna een sleutel die al actief is.'),
        confirmText: $t('Goedkeuren'),
        destructive: false,
    });
    if (!confirmed) {
        return;
    }

    approvingId.value = key.id;
    try {
        const approved = await approveSecurityKey(key);
        if (approved) {
            keys.value = (keys.value ?? []).map(k => k.id === approved.id ? approved : k);
            Toast.success($t('De beveiligingssleutel is goedgekeurd.')).show();
        } else {
            Toast.info($t('Goedkeuren geannuleerd. Je hebt een sleutel nodig die al actief is.')).show();
        }
    } catch (error) {
        errors.handle({ error });
    } finally {
        approvingId.value = null;
    }
}

async function add() {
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
