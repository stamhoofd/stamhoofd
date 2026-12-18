<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <div v-if="keys" class="st-view" data-testid="security-keys-view">
            <STNavigationBar :title="$t('Beveiligingssleutels')" />

            <main>
                <h1>{{ $t('Beveiligingssleutels') }}</h1>
                <p>{{ $t('Met een beveiligingssleutel (een hardwaresleutel of passkey) worden gevoelige gegevens versleuteld bewaard. Enkel wie een van de sleutels bij de hand heeft, kan die gegevens lezen.') }}</p>

                <p v-if="keys.length === 0" class="info-box" data-testid="no-security-keys">
                    {{ $t('Er is nog geen beveiligingssleutel toegevoegd.') }}
                </p>
                <STList v-else>
                    <STListItem v-for="key of keys" :key="key.id" data-testid="security-key-item" :data-type="key.type">
                        <template #left>
                            <IconContainer :icon="key.icon" />
                        </template>
                        <h2 class="style-title-list">
                            {{ key.name }}
                        </h2>
                        <p class="style-description-small" data-testid="security-key-type">
                            {{ getEncryptionKeyTypeName(key.type) }}
                        </p>
                        <p class="style-description-small">
                            {{ $t('%g7', { date: Formatter.dateTime(key.createdAt) }) }}
                        </p>
                    </STListItem>
                </STList>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { EncryptionKey, getEncryptionKeyTypeName } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { onMounted, ref } from 'vue';

import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import IconContainer from '#icons/IconContainer.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();

/**
 * The keys of the organization in scope, or of the platform when there is none: that follows from
 * the server of the session. Null until they are loaded.
 */
const keys = ref<EncryptionKey[] | null>(null);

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
</script>
