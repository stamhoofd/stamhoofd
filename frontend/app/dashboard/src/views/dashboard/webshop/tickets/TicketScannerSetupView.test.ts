import { SimpleError } from '@stamhoofd/common-errors';
import { PrivateWebshop, Product, ProductType, TranslatedString, WebshopMetaData, WebshopPreview, WebshopTicketType } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { shallowReactive } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import TicketScannerSetupView from './TicketScannerSetupView.vue';

vi.mock('@stamhoofd/frontend-i18n/LocalizedDomains', () => ({ LocalizedDomains: { getDocs: () => '#' } }));

function renderSetupView(loadWebshopIfNeeded: (manager: { webshop: PrivateWebshop | null }) => Promise<PrivateWebshop>, webshop: PrivateWebshop | null = null) {
    const meta = WebshopMetaData.create({ name: TranslatedString.create('Eetfestijn'), ticketType: WebshopTicketType.Tickets });
    const manager = shallowReactive({
        webshop,
        preview: WebshopPreview.create({ meta }),
        syncState: null,
        syncSignal: new AbortController().signal,
        loadWebshopIfNeeded: vi.fn(() => loadWebshopIfNeeded(manager)),
        syncAll: vi.fn().mockResolvedValue(undefined),
        settings: { get: vi.fn().mockResolvedValue(['stored-product-id']), set: vi.fn().mockResolvedValue(undefined) },
        database: { isSupported: vi.fn().mockResolvedValue(true) },
    });

    render(TicketScannerSetupView, {
        props: { webshopManager: manager as unknown as WebshopManager },
        global: {
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
    return manager;
}

function createTicketWebshop() {
    return PrivateWebshop.create({
        meta: WebshopMetaData.create({ name: TranslatedString.create('Eetfestijn'), ticketType: WebshopTicketType.Tickets }),
        products: [
            Product.create({ name: TranslatedString.create('Inkomticket'), type: ProductType.Ticket }),
            Product.create({ name: TranslatedString.create('Drankkaart'), type: ProductType.Ticket }),
        ],
    });
}

test('shows the error and loads again on retry when loading the webshop fails', async () => {
    let shouldFail = true;
    const manager = renderSetupView(async (manager) => {
        if (shouldFail) {
            throw new SimpleError({ code: 'server_error', message: 'De server is tijdelijk onbereikbaar' });
        }
        manager.webshop = createTicketWebshop();
        return manager.webshop;
    });

    await expect.element(page.getByText('De server is tijdelijk onbereikbaar')).toBeVisible();
    expect(document.querySelector('main .spinner-container, main .spinner')).toBeNull();

    shouldFail = false;
    await page.getByTestId('ticket-scanner-setup-retry-button').click();

    await expect.element(page.getByRole('heading', { name: 'Inkomticket' })).toBeVisible();
    await expect.element(page.getByText('De server is tijdelijk onbereikbaar')).not.toBeInTheDocument();
    await expect.element(page.getByTestId('ticket-scanner-setup-retry-button')).not.toBeInTheDocument();
    expect(manager.loadWebshopIfNeeded).toHaveBeenCalledTimes(2);
});

test('shows the tickets without an error when the webshop loads', async () => {
    renderSetupView(async (manager) => {
        manager.webshop = createTicketWebshop();
        return manager.webshop;
    });

    await expect.element(page.getByRole('heading', { name: 'Inkomticket' })).toBeVisible();
    await expect.element(page.getByTestId('ticket-scanner-setup-retry-button')).not.toBeInTheDocument();
});

const failLoad = () => Promise.reject(new SimpleError({ code: 'server_error', message: 'De server is tijdelijk onbereikbaar' }));

test('hides the error when the webshop gets loaded elsewhere after a failed load', async () => {
    const manager = renderSetupView(failLoad);
    await expect.element(page.getByText('De server is tijdelijk onbereikbaar')).toBeVisible();

    manager.webshop = createTicketWebshop();

    await expect.element(page.getByRole('heading', { name: 'Inkomticket' })).toBeVisible();
    await expect.element(page.getByText('De server is tijdelijk onbereikbaar')).not.toBeInTheDocument();
    await expect.element(page.getByTestId('ticket-scanner-setup-retry-button')).not.toBeInTheDocument();
});

test('shows no error when the webshop is already loaded', async () => {
    const webshop = createTicketWebshop();
    renderSetupView(() => Promise.resolve(webshop), webshop);

    await expect.element(page.getByRole('heading', { name: 'Inkomticket' })).toBeVisible();
    await expect.element(page.getByTestId('ticket-scanner-setup-retry-button')).not.toBeInTheDocument();
    expect(document.querySelector('.error-box')).toBeNull();
});

test('starting after a failed load keeps the stored ticket selection', async () => {
    const manager = renderSetupView(failLoad);
    await expect.element(page.getByText('De server is tijdelijk onbereikbaar')).toBeVisible();

    await page.getByTestId('start-scan-tickets-button').click();

    expect(manager.settings.set).not.toHaveBeenCalled();
});

test('starting saves the ticket selection once the stored one was read', async () => {
    const webshop = createTicketWebshop();
    const manager = renderSetupView(() => Promise.resolve(webshop), webshop);
    await vi.waitFor(() => expect(manager.settings.get).toHaveBeenCalledWith('disabledProducts'));

    await page.getByRole('heading', { name: 'Drankkaart' }).click();
    await page.getByTestId('start-scan-tickets-button').click();

    expect(manager.settings.set).toHaveBeenCalledWith('disabledProducts', [webshop.products[1].id]);
});
