<template>
    <div class="st-view" data-testid="transfer-payment-view">
        <STNavigationBar :disable-pop="true" :disable-dismiss="!isPopup" :title="$t(`%ko`)" />

        <main>
            <h1 v-if="created && type === 'order'">
                {{ $t('%kT') }}
            </h1>
            <h1 v-else-if="created">
                {{ $t('%kU') }}
            </h1>
            <h1 v-else-if="payment.price < 0">
                {{ $t('%kV') }}
            </h1>
            <h1 v-else>
                {{ $t('%kW') }}
            </h1>

            <p v-if="payment.price > 0 && payment.status !== 'Succeeded'">
                <template v-if="payment.transferSettings?.infoDescription">
                    {{ payment.transferSettings.infoDescription }}
                </template>
                <template v-else-if="created">
                    {{ $t('%kX', {description: formattedTransferDescription ?? ''}) }}
                </template>
                <template v-else>
                    {{ $t('%kY', {description: transferDescription ?? ''}) }}
                </template>
            </p>
            <p v-else-if="payment.price < 0 && payment.status !== 'Succeeded' && !created">
                {{ $t('%kZ') }}
            </p>
            <p v-else-if="payment.price < 0 && payment.status === 'Succeeded'" class="success-box">
                {{ $t('%ka') }}
            </p>

            <div class="payment-split">
                <div class="rectangle">
                    <div v-if="payment.price > 0" class="rectangle-top hide-smartphone">
                        {{ $t('%kb') }}
                    </div>
                    <table class="payment-transfer-table rectangle">
                        <tbody>
                            <tr>
                                <td>{{ $t('%1JL') }}</td>
                                <td v-copyable="(Math.round(payment.price / 100) / 100).toString()" class="style-copyable" v-tooltip="$t('%Ip')">
                                    {{ formatPrice(payment.price) }}
                                </td>
                            </tr>
                            <tr v-if="payment.price > 0">
                                <td>{{ $t('%J5') }}</td>
                                <td v-copyable="creditor" class="style-copyable" v-tooltip="$t('%Ip')">
                                    {{ creditor }}
                                </td>
                            </tr>
                            <tr v-if="payment.price > 0">
                                <td>{{ $t('%kc') }}</td>
                                <td v-copyable="iban" class="style-copyable" v-tooltip="$t('%Ip')">
                                    {{ iban }}
                                </td>
                            </tr>
                            <tr v-if="payment.price > 0">
                                <td v-if="isStructured && isBelgium">
                                    {{ $t('%J8') }}
                                </td>
                                <td v-else-if="isStructured">
                                    {{ $t('%kd') }}
                                </td>
                                <td v-else>
                                    {{ $t('%J8') }}
                                </td>
                                <td v-copyable="transferDescription" class="style-copyable" v-tooltip="$t('%Ip')">
                                    {{ formattedTransferDescription }}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <div v-if="payment.price > 0" class="hide-smartphone rectangle">
                    <div class="rectangle-top">
                        {{ $t('%ke') }}
                    </div>
                    <div class="rectangle-bottom">
                        <img v-if="isBelgium" src="@stamhoofd/assets/images/partners/scan-apps-belgium.svg"><img v-else src="@stamhoofd/assets/images/partners/scan-apps-nl.svg">
                    </div>
                    <img v-if="QRCodeUrl" :src="QRCodeUrl" width="228" height="228">
                </div>
            </div>

            <template v-if="proFormaInvoice">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('Pro forma factuur') }}
                </STTitle>
                <p>{{ $t('Je krijgt de factuur na je betaling. Betaal je op bestelbon? Vraag die aan met de pro forma. Het bestelbonnummer kan je later aanvullen bij Boekhouding, onder Facturen en betaalinstellingen.') }}</p>
                <STButtonBar>
                    <STButton icon="download" data-testid="download-pro-forma" @click="downloadProFormaInvoice(proFormaInvoice)">
                        {{ $t('Pro forma factuur downloaden') }}
                    </STButton>
                </STButtonBar>
            </template>

            <div v-if="false && isBelgium && getOS() === 'iOS' && payment.price > 0 && payment.status !== 'Succeeded'" class="only-smartphone container">
                <hr>
                <h2>{{ $t('%kf') }}</h2>
                <p>{{ $t('%kg') }}</p>

                <STList>
                    <STListItem element-name="a" :href="'com.kbc.mobilesignqrcode://'+qrMessage">
                        <template #left>
                            <img class="payment-app-logo" src="@stamhoofd/assets/images/partners/kbc/app.svg">
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%1h') }}
                        </h3>
                        <p class="style-description">
                            {{ $t('%kh') }}
                        </p>
                    </STListItem>

                    <STListItem element-name="a" :href="'bepingib://'">
                        <template #left>
                            <img class="payment-app-logo" src="@stamhoofd/assets/images/partners/ing/app.svg">
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%1e') }}
                        </h3>
                        <p class="style-description">
                            {{ $t('%ki') }}
                        </p>
                    </STListItem>

                    <STListItem element-name="a" :href="'BEPbelfius://'">
                        <template #left>
                            <img class="payment-app-logo" src="@stamhoofd/assets/images/partners/belfius/app.svg">
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%P') }}
                        </h3>
                        <p class="style-description">
                            {{ $t('%ki') }}
                        </p>
                    </STListItem>

                    <STListItem element-name="a" :href="'easybanking://'">
                        <template #left>
                            <img class="payment-app-logo" src="@stamhoofd/assets/images/partners/bnp/app.png">
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%b') }}
                        </h3>
                        <p class="style-description">
                            {{ $t('%ki') }}
                        </p>
                    </STListItem>

                    <STListItem element-name="a" :href="'BEPargenta://'">
                        <template #left>
                            <img class="payment-app-logo" src="@stamhoofd/assets/images/partners/argenta/app.png">
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%kj') }}
                        </h3>
                        <p class="style-description">
                            {{ $t('%ki') }}
                        </p>
                    </STListItem>

                    <STListItem element-name="a" :href="'HBApp://'">
                        <template #left>
                            <img class="payment-app-logo" src="@stamhoofd/assets/images/partners/hello-bank/app.png">
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%V') }}
                        </h3>
                        <p class="style-description">
                            {{ $t('%ki') }}
                        </p>
                    </STListItem>
                </STList>

                <p class="style-description">
                    {{ $t('%kk') }}
                </p>
            </div>

            <p v-if="payment.price > 0 && payment.status === 'Succeeded'" class="success-box">
                {{ $t('%kl') }}
            </p>
            <template v-else-if="payment.price > 0 && created">
                <p v-if="isBelgium" class="hide-smartphone info-box">
                    <span>*{{ $t('%km') }} <a class="inline-link" :href="$domains.getDocs('betalen-qr-code')" target="_blank">{{ $t('%19t') }}</a></span>
                </p>
                <p v-else class="hide-smartphone info-box">
                    {{ $t('%kn') }}
                </p>
            </template>
        </main>

        <STToolbar v-if="!isPopup">
            <template #right>
                <button v-if="payment.price > 0 && payment.status !== 'Succeeded'" class="button secundary hide-smartphone" type="button" @click="helpMe">
                    <span class="icon help" />
                    <span>{{ $t('%kI') }}</span>
                </button>
                <button class="button primary" type="button" data-testid="transfer-continue-button" @click="goNext">
                    <span>{{ $t('%16p') }}</span>
                    <span class="icon arrow-right" />
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import type { NavigationActions } from '#types/NavigationActions.ts';
import { useCanDismiss, useDismiss, usePop } from '@stamhoofd/browser-navigation';
import type { BaseOrganization, Organization, Payment, TransferSettings } from '@stamhoofd/structures';
import { TransferDescriptionType } from '@stamhoofd/structures';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { Country } from '@stamhoofd/types/Country';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';

import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import STToolbar from '../navigation/STToolbar.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { useNavigationActions } from '../types/NavigationActions';
import { usePreventLeave } from '#hooks/usePreventLeave.ts';
import { useDownloadInvoice } from '../payments/hooks/useDownloadInvoice';

const props = withDefaults(defineProps<{
    payment: Payment;
    created?: boolean;
    type: 'registration' | 'order' | 'packages';
    organization: BaseOrganization;

    /**
     * Fallback only
     */
    settings?: TransferSettings | null;
    isPopup?: boolean;
    proFormaInvoice?: ProFormaInvoice | null;
    finishedHandler?: ((payment: Payment | null, navigate: NavigationActions) => void) | null;
}>(), {
    created: false,
    settings: null,
    isPopup: false,
    proFormaInvoice: null,
    finishedHandler: null,
});

const QRCodeUrl = ref<string | null>(null);
const canDismiss = useCanDismiss();
const dismiss = useDismiss();
const pop = usePop();

const navigate = useNavigationActions();
const { downloadProFormaInvoice } = useDownloadInvoice();

onMounted(() => {
    generateQRCode().catch(reportCaughtException('browser.components.transfer_payment_view'));
});

function getOS(): string {
    const userAgent = navigator.userAgent || navigator.vendor;

    if (/android/i.test(userAgent)) {
        return 'android';
    }

    if (/Mac OS X 10_14|Mac OS X 10_13|Mac OS X 10_12|Mac OS X 10_11|Mac OS X 10_10|Mac OS X 10_9/.test(userAgent)) {
        // Different sms protocol
        return 'macOS-old';
    }

    // iOS detection from: http://stackoverflow.com/a/9039885/177710
    if (/iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream) {
        return 'iOS';
    }

    // iPad on iOS 13 detection
    if (navigator.userAgent.includes('Mac') && 'ontouchend' in document) {
        return 'iOS';
    }

    if (navigator.platform.toUpperCase().indexOf('MAC') >= 0) {
        return 'macOS';
    }

    if (navigator.platform.toUpperCase().indexOf('WIN') >= 0) {
        return 'windows';
    }

    if (navigator.platform.toUpperCase().indexOf('IPHONE') >= 0) {
        return 'iOS';
    }

    if (navigator.platform.toUpperCase().indexOf('ANDROID') >= 0) {
        return 'android';
    }

    return 'unknown';
}

usePreventLeave(() => {
    if (props.type === 'registration') {
        // This message is not visible on most browsers
        return $t('%12t');
    }

    if (props.type === 'packages') {
        // This message is not visible on most browsers
        return $t('%1Qe');
    }

    // This message is not visible on most browsers
    return $t('%12u');
});

function shouldNavigateAway() {
    if (!props.created) {
        return true;
    }
    return false;
}

const transferSettings = computed(() => props.payment.transferSettings ?? props.settings);
const isBelgium = computed(() => props.organization.address.country === Country.Belgium);
const isStructured = computed(() => transferSettings.value?.type === TransferDescriptionType.Structured);
const iban = computed(() => transferSettings.value?.iban ?? '');
const creditor = computed(() => transferSettings.value?.creditor ?? props.organization.name);
const transferDescription = computed(() => props.payment.transferDescription);
const formattedTransferDescription = computed(() => {
    if (isStructured.value && !isBelgium.value && transferDescription.value) {
        return transferDescription.value.match(/.{1,4}/g)?.join(' ') ?? transferDescription.value;
    }
    return transferDescription.value;
});

const qrMessage = computed(() => {
    const ibanValue = iban.value;
    const creditorValue = creditor.value;

    // BUG in Fortis app -> need to fill in at least one character for the BIC/SWIFT field, otherwise it won't work
    const bic = '_';

    // Note: structured reference still as normal description (the structured reference ISO is not supported)
    return 'BCD\n001\n1\nSCT\n' + bic + '\n' + creditorValue + '\n' + ibanValue + '\nEUR' + (Math.round(props.payment.price / 100) / 100).toFixed(2) + '\n\n\n' + transferDescription.value?.substring(0, 140) + '\n' + LocalizedDomains.getDocs('betalen-qr-code');
});

async function generateQRCode() {
    try {
        const QRCode = (await import(/* webpackChunkName: "QRCode" */ 'qrcode')).default;
        QRCodeUrl.value = await QRCode.toDataURL(qrMessage.value);
    } catch (e) {
        reportBrowserException('browser.components.transfer_payment_view', e);
        console.error(e);
        return;
    }
}

function helpMe() {
    if (props.type === 'packages') {
        new CenteredMessage($t('%kI'), $t('%1UH')).addCloseButton().show();
    } else if (props.type === 'order') {
        new CenteredMessage($t('%kI'), $t('%12v')).addCloseButton().show();
    } else {
        new CenteredMessage($t('%kI'), $t('%12w')).addCloseButton().show();
    }
}

function goNext() {
    if (props.finishedHandler) {
        props.finishedHandler(props.payment, navigate);
        return;
    }

    if (canDismiss.value) {
        dismiss({ force: true })?.catch(reportCaughtException('browser.navigation.dismiss'));
        return;
    }
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

defineExpose({
    shouldNavigateAway,
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.payment-split {
    display: flex;
    flex-direction: row;
    padding: 15px 0;

    @media (max-width: 800px) {
        padding: 0;
        flex-direction: column;
    }

    > .rectangle {
        border: 2px solid $color-border;
        border-radius: 8px;
        padding: 20px;
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;

        > table {
            align-self: flex-start;
            margin-left: 10px;

            @media (max-width: 800px) {
                margin-left: 0px;
            }
        }

        @media (max-width: 800px) {
            padding: 0;
            border: 0;
        }

        >.rectangle-top {
            position: absolute;
            top: 0;
            transform: translate(-50%, -50%);
            background: $color-background;
            text-align: center;
            left: 50%;
            max-width: 90%;
            padding: 0 15px;
            box-sizing: border-box;
            line-height: 1.4;

            @extend %style-interactive-small;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
        }

        >.rectangle-bottom {
            position: absolute;
            bottom: 0;
            transform: translate(-50%, 50%);
            background: $color-background;
            text-align: center;
            left: 50%;
            max-width: 90%;
            padding: 0 15px;
            box-sizing: border-box;

            @extend %style-interactive-small;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
        }

        &:first-child {
            flex-grow: 1;
            margin-right: 15px;;
            padding: 15px 15px;

            @media (max-width: 800px) {
                margin-right: 0px;
                margin-bottom: 30px;
                padding: 0;
            }
        }
    }

    @media (max-width: 800px) {
        .hide-smartphone {
            display: none;
        }
    }
}
.payment-transfer-table {
    td {
        vertical-align: baseline;
        touch-action: manipulation;
        cursor: pointer;

        &:focus {
            @include color-on-background($color-primary);
            outline: none;
        }
    }
    td:first-child {
        @extend %style-title-3;
        padding: 7px 15px 7px 0;
        white-space: nowrap;

        @media (max-width: 400px) {
            font-size: 12px;
        }
    }

    td:last-child {
        @extend %style-description;

        @media (max-width: 400px) {
            font-size: 12px;
        }
    }
}
.payment-app-logo {
    height: 35px;
}
</style>
