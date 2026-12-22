import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { HistoryManager } from './HistoryManager.js';
import { ReactiveUrl } from './utils/navigationHooks.js';

const testPageHref = location.href;

beforeAll(() => {
    HistoryManager.activate();
    HistoryManager.pageLoadedAt = 0;
});

afterAll(() => {
    history.replaceState(history.state, '', testPageHref);
});

function addressBar() {
    return location.pathname + location.search;
}

describe('HistoryManager.setUrl', () => {
    test('resets the address bar when returning to a first view without a URL of its own', async () => {
        const rootIndex = HistoryManager.returnToHistoryIndex(0);
        // A view that opens without its own browser history entry, such as when the page loads on its URL
        HistoryManager.pushState(null, null, { adjustHistory: false });
        HistoryManager.setUrl(new ReactiveUrl({ url: 'product' }));
        await expect.poll(addressBar).toBe('/product');

        HistoryManager.returnToHistoryIndex(rootIndex);
        HistoryManager.setUrl(null, undefined, rootIndex);
        await expect.poll(addressBar).toBe('/');
    });

    test('writes the URL of an earlier state in the address bar while a view without a URL of its own is on top', async () => {
        const tableUrl = new ReactiveUrl({ url: 'leden' });
        HistoryManager.pushState(tableUrl, null);
        const tableIndex = HistoryManager.counter;
        // A sheet sets the URL it inherited from the table on its own state
        HistoryManager.pushState(null, null);
        const sheetIndex = HistoryManager.counter;
        HistoryManager.setUrl(tableUrl, undefined, sheetIndex);
        // A view in the sheet without a URL of its own
        HistoryManager.pushState(null, null);
        await expect.poll(addressBar).toBe('/leden');

        HistoryManager.setUrl(new ReactiveUrl({ url: 'leden', query: new URLSearchParams({ filter: '(age:($gte:18))' }) }), undefined, tableIndex);
        await expect.poll(addressBar).toBe('/leden?filter=(age:($gte:18))');

        // The sheet sets the URL it inherited again, such as when it shows its first view again
        HistoryManager.setUrl(tableUrl, undefined, sheetIndex);
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(addressBar()).toBe('/leden?filter=(age:($gte:18))');
        expect(HistoryManager.getStateUrl(sheetIndex).transformedHref).toBe('/leden?filter=(age:($gte:18))');
    });

    test('keeps the address bar when the view on top has a URL of its own', async () => {
        HistoryManager.pushState(new ReactiveUrl({ url: 'leden' }), null);
        const tableIndex = HistoryManager.counter;
        HistoryManager.pushState(new ReactiveUrl({ url: 'leden/jan' }), null);
        await expect.poll(addressBar).toBe('/leden/jan');

        HistoryManager.setUrl(new ReactiveUrl({ url: 'leden', query: new URLSearchParams({ filter: '(age:($gte:18))' }) }), undefined, tableIndex);
        // The URL changes after a short delay, so wait longer than that before checking it did not change
        await new Promise(resolve => setTimeout(resolve, 300));

        expect(addressBar()).toBe('/leden/jan');
        expect(HistoryManager.getStateUrl(tableIndex).transformedHref).toBe('/leden?filter=(age:($gte:18))');
    });

    test('a popup that changes the URL it inherited does not change the URL of the view below it', async () => {
        const paymentUrl = new ReactiveUrl({ url: 'betalingen/1' });
        HistoryManager.pushState(paymentUrl, null);
        const paymentIndex = HistoryManager.counter;
        // A popup without a URL of its own, such as the audit logs of the payment, with a filter in its URL
        HistoryManager.pushState(null, null);
        const popupIndex = HistoryManager.counter;
        HistoryManager.setUrl(paymentUrl, undefined, popupIndex);
        HistoryManager.setUrl(new ReactiveUrl({ url: 'betalingen/1', query: new URLSearchParams({ filter: '(type:x)' }) }), undefined, popupIndex);
        await expect.poll(addressBar).toBe('/betalingen/1?filter=(type:x)');

        // The payment view sets its URL again after the popup closed
        HistoryManager.setUrl(paymentUrl, undefined, paymentIndex);

        expect(HistoryManager.getStateUrl(paymentIndex).transformedHref).toBe('/betalingen/1');
    });
});
