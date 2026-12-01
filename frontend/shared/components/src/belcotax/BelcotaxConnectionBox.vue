<template>
    <div class="container" data-testid="belcotax-company" :data-company-number="companyNumber">
        <hr>
        <h2>
            {{ title }} <span class="title-suffix">{{ formatBelcotaxCompanyNumber(companyNumber) }}</span>
        </h2>

        <p v-if="connection?.hasAuthProblem" class="error-box" data-testid="belcotax-auth-problem">
            {{ $t('Deze koppeling werkt niet meer. Een wettelijk vertegenwoordiger moet opnieuw koppelen.') }}
        </p>

        <STList class="info">
            <STListItem>
                <h3 class="style-definition-label">
                    {{ $t('Status') }}
                </h3>
                <p v-if="!connection" class="style-definition-text with-icons" data-testid="belcotax-status">
                    <span>{{ $t('Niet gekoppeld') }}</span>
                    <span class="icon canceled gray small" />
                </p>
                <p v-else-if="connection.hasAuthProblem" class="style-definition-text with-icons" data-testid="belcotax-status">
                    <span>{{ $t('Opnieuw koppelen nodig') }}</span>
                    <span class="icon canceled red small" />
                </p>
                <p v-else class="style-definition-text with-icons" data-testid="belcotax-status">
                    <span>{{ $t('Gekoppeld') }}</span>
                    <span class="icon success primary small" />
                </p>
            </STListItem>

            <STListItem v-if="connection">
                <h3 class="style-definition-label">
                    {{ $t('Gekoppeld door') }}
                </h3>
                <p class="style-definition-text">
                    {{ connection.representativeName }}
                </p>
            </STListItem>

            <STListItem v-if="connection">
                <h3 class="style-definition-label">
                    {{ $t('Geldig tot') }}
                </h3>
                <p class="style-definition-text">
                    {{ Formatter.date(connection.validUntil, true) }}
                </p>
            </STListItem>
        </STList>

        <p class="style-button-bar">
            <LoadingButton :loading="connecting">
                <button :class="connection && !connection.hasAuthProblem ? 'button secundary' : 'button primary'" type="button" data-testid="belcotax-connect" :disabled="disabled" @click="emit('connect')">
                    <span>{{ connection ? $t('Opnieuw koppelen') : $t('Koppelen') }}</span>
                    <span class="icon external" />
                </button>
            </LoadingButton>
        </p>
    </div>
</template>

<script lang="ts" setup>
import type { BelcotaxConnection } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { Formatter } from '@stamhoofd/utility';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import LoadingButton from '#navigation/LoadingButton.vue';
import { formatBelcotaxCompanyNumber } from './useBelcotaxConnect.ts';

defineProps<{
    title: string;
    /**
     * 10 digits, without separators
     */
    companyNumber: string;
    connection: BelcotaxConnection | null;
    connecting: boolean;
    disabled: boolean;
}>();

const emit = defineEmits<{
    connect: [];
}>();
</script>
