<template>
    <LoadingViewTransition>
        <div v-if="!loading" class="st-view ticket-view">
            <STNavigationBar v-if="!$isMobile" :large="!true">
                <template #left>
                    <OrganizationLogo :organization="organization" />
                </template>
            </STNavigationBar>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, NavigationController, useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';

import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import OrganizationLogo from '@stamhoofd/components/context/OrganizationLogo.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { CenteredMessage, CenteredMessageButton } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { useIsMobile } from '@stamhoofd/components/hooks/useIsMobile.ts';
import { TicketPublic } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import { useWebshopManager } from '../../composables/useWebshopManager';

const props = defineProps<{
    secret: string;
}>();

const webshopManager = useWebshopManager();
const present = usePresent();
const dismiss = useDismiss();
const isMobile = useIsMobile();

const loading = ref(true);
const tickets = ref<TicketPublic[]>([]) as Ref<TicketPublic[]>;

const organization = computed(() => webshopManager.organization);
const webshop = computed(() => webshopManager.webshop);

async function downloadTickets() {
    loading.value = true;

    try {
        const response = await webshopManager.optionalAuthenticatedServer.request({
            method: 'GET',
            path: '/webshop/' + webshopManager.webshop.id + '/tickets',
            query: {
                // Required because we don't need to repeat item information (network + database impact)
                secret: props.secret,
            },
            decoder: new ArrayDecoder(TicketPublic as Decoder<TicketPublic>),
        });
        if (response.data.length === 0) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Ticket not found',
                human: $t('%FZ'),
            });
        }
        tickets.value = response.data;
        openTicket();
    } catch (e) {
        if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasCode('not_found')) {
            // Without a ticket this view is empty and has no way back
            CenteredMessage.fromError(e).addCloseButton().show();
            dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
            return;
        }

        // Keep the view, so the ticket link is not lost when loading fails temporarily
        reportBrowserException('browser.webshop.ticket_view', e);
        console.error(e);
        CenteredMessage.fromError(e)
            .addButton(new CenteredMessageButton($t('%1EU'), {
                action: () => {
                    downloadTickets().catch(reportCaughtException('browser.webshop.ticket_view'));
                    return Promise.resolve();
                },
            }))
            .addCloseButton(undefined, () => dismiss({ force: true }))
            .show();
    }

    loading.value = false;
}

function openTicket() {
    present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/views/DetailedTicketView.vue'), {
                    ticket: tickets.value[0],
                    webshop: webshop.value,
                    organization: organization.value,
                    allowDismiss: false,
                    logo: !!isMobile,
                }),
            }),
        ],
        modalDisplayStyle: 'sheet',
        animated: false,
    }).catch(reportCaughtException('browser.navigation.present'));
}

function created() {
    downloadTickets().catch(reportCaughtException('browser.webshop.ticket_view'));
}

created();
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.ticket-view {
    --box-width: 400px;
}
</style>
