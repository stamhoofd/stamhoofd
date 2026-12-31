<template>
    <div class="st-view detailed-ticket-view" data-testid="detailed-ticket-view">
        <STNavigationBar :title="name" :disable-dismiss="!allowDismiss" :large="logo">
            <template #left>
                <OrganizationLogo v-if="logo" :organization="organization" />
            </template>
            <template v-if="canShare" #right>
                <button class="button icon share" type="button" :aria-label="$t('%YU')" @click="share" />
            </template>
        </STNavigationBar>
        <main>
            <figure class="qr-box">
                <div>
                    <img v-if="QRCodeUrl" :src="QRCodeUrl" :class="{ scanned: !!ticket.scannedAt}" class="peak-brightness" width="370" height="370" data-testid="qr-code"><div class="placeholder" />
                </div>
            </figure>

            <aside v-if="sponsors.length" class="stamhoofd-rosnops-box">
                <component :is="sponsor.url ? 'a' : 'div'" v-for="(sponsor, index) of sponsors" :key="sponsor.id" class="rosnops" :class="{visible: visibleSponsor === index, isLogo: !sponsor.banner}" :href="sponsor.url" target="_blank">
                    <ImageComponent v-if="sponsor.banner ?? sponsor.logo" :image="sponsor.banner ?? sponsor.logo!" :auto-height="true" />
                </component>
            </aside>

            <p class="event-name">
                {{ webshop.meta.name }}
            </p>
            <STTitle>
                {{ name }}
                <template v-if="ticket.getIndexText()" #suffix>
                    {{ ticket.getIndexText() }}
                </template>
            </STTitle>
            <p v-if="isSingle && order" class="description" v-text="$t('%x3')+order.number" />
            <p v-if="isSingle && order" class="description" v-text="order.data.customer.name" />
            <p v-if="cartItem.descriptionWithoutDate" class="description" v-text="cartItem.descriptionWithoutDate" />
            <p v-if="changedSeatString" class="warning-box">
                {{ changedSeatString }}
            </p>

            <STDefinitionList size="large" :aria-label="$t('%YI')">
                <STDefinitionListItem v-for="answer of answers" :key="answer.key" :label="answer.name" :value="answer.value" :description="answer.customer" data-testid="ticket-answer" />
                <STDefinitionListItem v-if="cartItem.product.location" :label="$t('%8a')" :value="cartItem.product.location.name || cartItem.product.location.address?.toString()" :description="cartItem.product.location.name ? cartItem.product.location.address?.toString() : null" />
                <STDefinitionListColumns :items="indexDescription.map(part => ({ label: part.title, value: part.value }))">
                    <template #footer>
                        <STButton variant="text" @click="showSeats">
                            {{ $t('%k6') }}
                            <template #suffix>
                                <STIcon name="arrow-right-small" />
                            </template>
                        </STButton>
                    </template>
                </STDefinitionListColumns>
                <STDefinitionListItem v-if="cartItem.product.dateRange" :label="$t('%ag')" :value="formatDateRange(cartItem.product.dateRange)" />
                <STDefinitionListItem v-if="price" :label="$t('%1IP')" :value="formatPrice(price)" />
            </STDefinitionList>
        </main>

        <STToolbar>
            <template #right>
                <button class="button primary" type="button" @click="download">
                    <span class="icon download" />
                    <span>{{ $t('%1Op') }}</span>
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import { ComponentWithProperties, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import ImageComponent from '#views/ImageComponent.vue';
import OrganizationLogo from '#context/OrganizationLogo.vue';

import STNavigationBar from '#navigation/STNavigationBar.vue';
import STToolbar from '#navigation/STToolbar.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListColumns from '@stamhoofd/ui/typography/STDefinitionListColumns.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { Order, Organization, ProductDateRange, TicketPublic, Webshop } from '@stamhoofd/structures';
import { WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = withDefaults(defineProps<{
    logo?: boolean;
    webshop: Webshop;
    organization: Organization;
    ticket: TicketPublic;
    order?: Order | null;
    allowDismiss?: boolean;
}>(), {
    logo: false,
    order: null,
    allowDismiss: true,
});

const show = useShow();
const QRCodeUrl = ref<string | null>(null);
const visibleSponsor = ref(0);

// TODO: multiple item support needed!
const cartItem = computed(() => props.ticket.items[0]);
// One ticket per order can be for several participants
const answers = computed(() => props.ticket.items.flatMap(item => item.getTicketAnswers(props.webshop).map(answer => ({
    ...answer,
    key: item.id + answer.id,
    customer: props.ticket.items.length > 1 ? item.customer?.name : undefined,
}))));
const indexDescription = computed(() => props.ticket.getIndexDescription(props.webshop));
const changedSeatString = computed(() => props.ticket.getChangedSeatString(props.webshop, true));
const sponsors = computed(() => (props.webshop.meta.sponsors?.sponsors ?? []).filter(s => s.onTickets && (s.banner || s.logo)));
const name = computed(() => props.ticket.getTitle());
const canShare = computed(() => !!navigator.share);
const price = computed(() => props.ticket.getPrice(props.order));
const isSingle = computed(() => props.webshop.meta.ticketType === WebshopTicketType.SingleTicket);

function share() {
    navigator.share({
        title: props.webshop.meta.name + ' - ' + name.value,
        text: $t('%12d'),
        url: qrMessage.value,
    }).catch(e => console.error(e));
}

function showSeats() {
    show({
        components: [
            AsyncComponent(() => import('#views/ShowSeatsView.vue'), {
                webshop: props.webshop,
                ticket: props.ticket,
                order: props.order,
                allowDismiss: props.allowDismiss,
            }),
        ],
    }).catch(reportCaughtException('browser.navigation.show'));
}

function formatPrice(price: number) {
    return Formatter.price(price);
}

function formatDateRange(dateRange: ProductDateRange) {
    return Formatter.capitalizeFirstLetter(dateRange.toString());
}

const qrMessage = computed(() => 'https://' + props.webshop.getUrl(props.organization) + '/tickets/' + props.ticket.secret);

let timer: ReturnType<typeof setTimeout>;

onMounted(() => {
    generateQRCode().catch(reportCaughtException('browser.components.detailed_ticket_view'));
    visibleSponsor.value = Math.floor(Math.random() * Math.max(0, sponsors.value.length - 1));

    timer = setInterval(() => {
        console.log('tick');
        if (visibleSponsor.value + 1 >= sponsors.value.length) {
            visibleSponsor.value = 0;
        } else {
            visibleSponsor.value = visibleSponsor.value + 1;
        }
    }, 3000);
});

onBeforeUnmount(() => {
    clearInterval(timer);
});

async function download() {
    const TicketBuilder = (await import(
        /* webpackChunkName: "TicketBuilder" */
        /* webpackPrefetch: true */
        '@stamhoofd/ticket-builder',
    )).TicketBuilder;

    const builder = new TicketBuilder([props.ticket], props.webshop, props.organization, props.order ?? undefined);
    await builder.download();
}

async function generateQRCode() {
    const QRCode = (await import(/* webpackChunkName: "QRCode" */ 'qrcode')).default;

    // Increase scanning speed on mobile screens by adding more correction levels
    QRCodeUrl.value = await QRCode.toDataURL(qrMessage.value, {
        margin: 0,
        width: 370,
        color: {
            light: '#ffffff',
            dark: '#000000',
        },
    });
}

function shouldNavigateAway() {
    return props.allowDismiss;
}

defineExpose({
    shouldNavigateAway,
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.detailed-ticket-view {
    main {
        --st-horizontal-padding: 30px;

        .sheet & {
            // Force extra padding on mobile devices
            --st-horizontal-padding: 40px;
        }

        > .event-name {
            @extend %style-title-prefix;
            padding-top: var(--st-horizontal-padding, 30px);
        }

        > h1 {
            @extend %style-title-1;
        }

        > .description {
            @extend %style-description-small;
            padding-top: 10px;
            text-overflow: ellipsis;
            overflow: hidden;
            display: -webkit-box;
            white-space: pre-wrap;
            // line-clamp: 2; /* number of lines to show */
            // -webkit-line-clamp: 2; /* number of lines to show */
            // -webkit-box-orient: vertical;

            + .description {
                padding-top: 0;
            }
        }

        > .price {
            font-size: 14px;
            line-height: 1.4;
            font-weight: 600;
            padding-top: 10px;
            @include color-on-background($color-primary);
            display: flex;
            flex-direction: row;

            .style-tag {
                margin-left: auto;
            }
        }
    }

    .qr-box {
        max-width: calc(100vh - 200px);
        max-width: calc(100dvh - 200px);
        margin: 0 auto;

        > div {
            position: relative;

            &:before {
                position: absolute;
                content: "";
                top: -30px;
                left: -30px;
                right: -30px;
                bottom: -30px;
                border-radius: $border-radius;
                background: white; // no variable here, because should be white (qr code)
                display: none;
            }
        }

        body.dark & {
            padding-top: 30px;
            padding-bottom: 10px;

            > div:before {
                display: block;
            }
        }

        body:not(.light) & {
            @media (prefers-color-scheme: dark) {
                padding-top: 30px;
                padding-bottom: 10px;

                > div:before {
                    display: block;
                }
            }
        }

        img, .placeholder {
            width: auto;
            height: auto;
            max-width: 100%;

        }

        img {
            position: absolute;
        }

        .placeholder {
            width: 100%;
            padding-bottom: 100%;
            padding-bottom: min(370px, 100%);
            max-width: 370px;
        }

        > span {
            display: block;
            color: $color-gray-text;
            font-size: 10px;
            font-weight: bold;
        }
    }

    .stamhoofd-rosnops-box {
        margin-top: 10px;
        margin-bottom: -10px;
        width: 100%;

        body.dark & {
            // We need more white space around the logo in dark mode
            margin-top: 30px;
        }

        body:not(.light) & {
            @media (prefers-color-scheme: dark) {
                // We need more white space around the logo in dark mode
                margin-top: 30px;
            }
        }

        display: grid;
        grid-template-columns: auto;
        grid-template-rows: 1fr;
    }

    .rosnops {
        grid-area: 1 / 1 / 1 / 1;
        align-self: stretch;
        opacity: 0;
        transition: opacity 0.2s;
        border-radius: $border-radius;
        pointer-events: none;

        &.visible {
            opacity: 1;
            pointer-events: auto;
        }

        > .image-component {
            max-height: 150px;
        }

        &.isLogo {
            box-shadow: 0px 1px 1px 0px rgba(0, 0, 0, 0.1);
            border: $border-width solid $color-border;
            background: white;
            display: grid;
            align-items: center;

            >.image-component {
                max-height: 80px;
                margin: 15px 50px;
                border-radius: 0;
            }
        }
    }
}
</style>
