<template>
    <template v-if="$setupSteps && !$setupSteps.isEmpty()">
        <TransitionFade>
            <p v-if="$areAllComplete && !$overrideShowSteps" key="done" class="success-box selectable with-button" @click="showSteps">
                {{ $t('%9') }}

                <button class="button text" type="button">
                    {{ $t('%Wu') }}
                </button>
            </p>
            <div v-else key="steps" class="container">
                <hr>
                <h2>{{ $t('%A') }}</h2>
                <p>{{ $t('%C') }} <a :href="$domains.getDocs('vlagmoment')" class="inline-link" target="_blank">{{ $t('%19t') }}</a></p>
                <SetupStepRows :steps="$setupSteps" list-type="todo" @select="onClickStep" />
            </div>
        </TransitionFade>
    </template>
    <template v-else>
        <p v-if="$isPlatform && organization$?.period.period.id !== platform.period.id" class="info-box">
            {{ $t('%B') }}
        </p>
    </template>
</template>

<script setup lang="ts">
import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { defineRoutes, useNavigate } from '@stamhoofd/browser-navigation';

import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import SetupStepRows from '@stamhoofd/components/setupSteps/SetupStepRows.vue';
import TransitionFade from '@stamhoofd/components/transitions/TransitionFade.vue';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useVisibilityChange } from '@stamhoofd/components/hooks/useVisibilityChange.ts';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { SetupStepType } from '@stamhoofd/structures';
import { computed, onActivated, ref } from 'vue';

const organization$ = useOrganization();
const platform = usePlatform();
const organizationManager = useOrganizationManager();
const $navigate = useNavigate();

const $overrideShowSteps = ref(false);
const $setupSteps = computed(() => organization$.value?.period.setupSteps);
const $areAllComplete = computed(() => $setupSteps.value?.areAllComplete() ?? false);

onActivated(() => forceUpdateOrganization());
useVisibilityChange(() => forceUpdateOrganization(), undefined, undefined, { onFocusChange: true });

async function forceUpdateOrganization() {
    await organizationManager.value.forceUpdate();
}

function showSteps() {
    $overrideShowSteps.value = true;
}

function paramToPropsFactory(record: Record<string, unknown> = {}): () => Promise<Record<string, unknown>> {
    return async () => {
        if (shouldUpdateOrganization) {
            try {
                await forceUpdateOrganization();
            } catch (error) {
                reportBrowserException('browser.dashboard.setup_steps_view', error);
                console.error(error);
            }
        }
        shouldUpdateOrganization = false;
        return record;
    };
}

enum Routes {
    Premises = 'lokalen',
    Groups = 'leeftijdsgroepen',
    Responsibilities = 'functies',
    ResponsibilityPermissions = 'toegangsrechten',
    Companies = 'companies',
    Emails = 'emails',
    Payment = 'payment',
}

defineRoutes([
    {
        url: Routes.Premises,
        present: 'popup',
        component: async () => (await import('../../views/dashboard/settings/PremisesView.vue')).default,
        defaultProperties: paramToPropsFactory({ isReview: true }),
    },
    {
        url: Routes.Companies,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/organizations/GeneralSettingsView.vue')).default,
        defaultProperties: paramToPropsFactory({ isReview: true }),
    },
    {
        url: Routes.Payment,
        present: 'popup',
        component: async () => (await import('../dashboard/settings/RegistrationPaymentSettingsView.vue')).default,
        defaultProperties: paramToPropsFactory({ isReview: true }),
    },
    {
        url: Routes.Groups,
        present: 'popup',
        component: async () => (await import('./GroupsReview.vue')).default,
        defaultProperties: paramToPropsFactory(),
    },
    {
        url: Routes.Responsibilities,
        present: 'popup',
        component: async () => (await import('./ResponsibilitiesReview.vue')).default,
        defaultProperties: paramToPropsFactory(),
    },
    {
        url: Routes.ResponsibilityPermissions,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/responsibilities/EditResponsibilitiesView.vue')).default,
        defaultProperties: paramToPropsFactory({ isReview: true }),
    },
    {
        url: Routes.Emails,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/email/EmailSettingsView.vue')).default,
        defaultProperties: paramToPropsFactory(),
    },
]);

let shouldUpdateOrganization = false;

async function onClickStep(type: SetupStepType) {
    shouldUpdateOrganization = true;

    switch (type) {
        case SetupStepType.Premises: {
            await $navigate(Routes.Premises);
            break;
        }
        case SetupStepType.Groups: {
            await $navigate(Routes.Groups);
            break;
        }
        case SetupStepType.Responsibilities: {
            await $navigate(Routes.Responsibilities);
            break;
        }
        case SetupStepType.ResponsibilityPermissions: {
            await $navigate(Routes.ResponsibilityPermissions);
            break;
        }
        case SetupStepType.Companies: {
            await $navigate(Routes.Companies);
            break;
        }
        case SetupStepType.Emails: {
            await $navigate(Routes.Emails);
            break;
        }
        case SetupStepType.Payment: {
            await $navigate(Routes.Payment);
            break;
        }
        case SetupStepType.Registrations: {
            await GlobalEventBus.sendEvent('selectTabById', 'members');
            break;
        }
    }
}
</script>
