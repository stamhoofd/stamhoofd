import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { h, render } from 'vue';
import StripeWaitingPage from './StripeWaitingPage.vue';

type WaitingText = {
    title: string;
    description?: string;
};

function showWaitingPage(tab: Window, text: WaitingText) {
    const page = tab.document;
    // An empty tab has no doctype, and some browsers still replace its content after opening it
    page.open();
    page.write('<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>');
    page.close();

    page.title = text.title;
    page.documentElement.lang = document.documentElement.lang;
    page.documentElement.style.cssText = document.documentElement.style.cssText;
    page.body.className = document.body.className;
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
        page.head.append(style.cloneNode(true));
    }
    render(h(StripeWaitingPage, text), page.body);
}

/**
 * Opens the tab in which Stripe will open, with a message until we know the address. Call this before the request,
 * otherwise the browser blocks the tab. Returns null when there is no tab, so Stripe has to open in the current one.
 */
export function openStripeTab(text: WaitingText = { title: $t('We openen Stripe') }): Window | null {
    const tab = AppManager.shared.isNative ? null : window.open('about:blank');
    if (tab) {
        try {
            showWaitingPage(tab, text);
        } catch (e) {
            // Stripe can open without the message
            reportBrowserException('browser.dashboard.payment_settings_view', e);
        }
    }
    return tab;
}
