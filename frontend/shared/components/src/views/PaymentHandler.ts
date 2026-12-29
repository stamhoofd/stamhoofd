import { reportCaughtException } from '#errors/reportCaughtException';
import type { Server } from '@stamhoofd/common-networking';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { BaseOrganization, Organization, Payment, TransferSettings } from '@stamhoofd/structures';
import { PaymentMethod, PaymentProvider, PaymentStatus } from '@stamhoofd/structures';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

import type { NavigationActions } from '../types/NavigationActions';

import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

export class PaymentHandler {
    static getOS(): string {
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

        if (navigator.platform.toUpperCase().includes('MAC')) {
            return 'macOS';
        }

        if (navigator.platform.toUpperCase().includes('WIN')) {
            return 'windows';
        }

        if (navigator.platform.toUpperCase().includes('IPHONE')) {
            return 'iOS';
        }

        if (navigator.platform.toUpperCase().includes('ANDROID')) {
            return 'android';
        }

        return 'unknown';
    }

    static async handlePayment(
        settings: {
            server: Server;
            organization: BaseOrganization;
            payment: Payment;
            paymentUrl: string | null;
            paymentQRCode: string | null;

            /**
             * @deprecated
             * Only used as fall back
             */
            transferSettings: TransferSettings | null;
            navigate: NavigationActions;
            type: 'order' | 'registration' | 'packages';
            /** Can be downloaded next to the transfer instructions */
            proFormaInvoice?: ProFormaInvoice | null;
        },
        successHandler: (payment: Payment, navigate: NavigationActions) => void | Promise<void>,
        failedHandler: (payment: Payment | null) => void | Promise<void>,
        transferHandler?: (payment: Payment | null) => void | Promise<void>,
    ) {
        const { payment, organization, server, navigate, paymentUrl, paymentQRCode, transferSettings } = settings;
        GlobalEventBus.sendEvent('paymentPatch', payment).catch(reportCaughtException('browser.application.event_listener'));

        if (payment.method === PaymentMethod.PointOfSale) {
            successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler'));
        } else if (payment.method === PaymentMethod.Transfer) {
            if (transferHandler) {
                transferHandler(payment)?.catch(reportCaughtException('browser.components.payment_handler'));
            }

            await navigate.show(AsyncComponent(() => import('./TransferPaymentView.vue'), {
                created: true,
                type: settings.type,
                organization,
                payment,
                settings: transferSettings,
                proFormaInvoice: settings.proFormaInvoice ?? null,
                finishedHandler: (payment: Payment, navigate: NavigationActions) => {
                    // Always go to success
                    successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler'));
                },
            }));
        } else if (payment.provider === PaymentProvider.Payconiq && paymentUrl) {
            if (!paymentQRCode || this.getOS() == 'android' || this.getOS() == 'iOS') {
                // we need this view for polling
                const buttonComponent = AsyncComponent(() => import('./PayconiqButtonView.vue'), {
                    paymentUrl,
                    server,
                    initialPayment: payment,
                    finishedHandler: (payment: Payment | null) => {
                        GlobalEventBus.sendEvent('paymentPatch', payment).catch(reportCaughtException('browser.application.event_listener'));
                        if (payment && payment.status == PaymentStatus.Succeeded) {
                            successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler')); // use component because payconiq closed itself + was a sheet
                        } else {
                            failedHandler(payment)?.catch(reportCaughtException('browser.components.payment_handler'));
                        }
                    },
                }).setDisplayStyle('sheet');
                await navigate.present(buttonComponent);
                return;
            } else {
                // only on desktop
                const bannerComponent = AsyncComponent(() => import('./PayconiqBannerView.vue'), {
                    paymentUrl: paymentQRCode,
                    server,
                    initialPayment: payment,
                    finishedHandler: (payment: Payment | null) => {
                        GlobalEventBus.sendEvent('paymentPatch', payment).catch(reportCaughtException('browser.application.event_listener'));
                        if (payment && payment.status == PaymentStatus.Succeeded) {
                            successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler')); // use component because payconiq closed itself + was a sheet
                        } else {
                            failedHandler(payment)?.catch(reportCaughtException('browser.components.payment_handler'));
                        }
                    },
                }).setDisplayStyle('sheet');
                await navigate.present(bannerComponent);
                return;
            }
        } else if (paymentUrl) {
            window.location.href = paymentUrl;
        } else if (payment.method === PaymentMethod.DirectDebit) {
            // For now we go to DirectDebit
            successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler'));
        } else if (payment.method === PaymentMethod.Unknown) {
            // For now we go to DirectDebit
            successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler'));
        } else {
            if (payment.status === PaymentStatus.Succeeded) {
                successHandler(payment, navigate)?.catch(reportCaughtException('browser.components.payment_handler'));
            } else {
                Toast.fromError($t('%1WW')).show();
            }
        }
    }
}
