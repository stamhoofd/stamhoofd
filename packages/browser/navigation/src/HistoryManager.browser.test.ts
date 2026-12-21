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
    test('writes the URL of an earlier state in the address bar while a view without a URL of its own is on top', async () => {
        const tableUrl = new ReactiveUrl({ url: 'leden' });
        HistoryManager.pushState(tableUrl, null);
        const tableIndex = HistoryManager.counter;
        // A sheet sets the URL it inherited from the table on its own state
        HistoryManager.pushState(null, null);
        const sheetIndex = HistoryManager.counter;
        HistoryManager.setUrl(tableUrl, undefined, sheetIndex);
        // A view in the sheet without a state of its own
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
});
