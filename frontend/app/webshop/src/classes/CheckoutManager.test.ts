import { DiscountCode, OrganizationMetaData, Product, Webshop, WebshopAuthType, WebshopMetaData } from '@stamhoofd/structures';
import { OrderedAmount, OrderLimit } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { WebshopCustomer } from '@stamhoofd/structures/webshops/WebshopCustomer.js';
import { beforeEach, expect, test, vi } from 'vitest';
import { isReactive, reactive, toRaw } from 'vue';
import { CheckoutManager } from './CheckoutManager';
import { WebshopManager } from './WebshopManager';

type Response = { data: WebshopCustomer };

beforeEach(() => {
    localStorage.clear();
});

function setup({ hidden = false } = {}) {
    const product = Product.create({ name: 'Concert', hidden });
    const webshop = Webshop.create({
        products: [product],
        meta: WebshopMetaData.create({ authType: WebshopAuthType.Required, orderLimits: [OrderLimit.create({ maximum: 2 })] }),
    });
    const requests: { codes: string[]; respond: (codes: (string | DiscountCode)[], ordered?: number) => void; fail: () => void }[] = [];
    const request = vi.fn(({ body }: { body: string[] }) => new Promise<Response>((resolve, reject) => {
        requests.push({
            codes: body,
            respond: (codes, ordered = 0) => resolve({
                data: WebshopCustomer.create({
                    orderedAmounts: [OrderedAmount.create({ productId: product.id, amount: ordered })],
                    discountCodes: codes.map(code => typeof code === 'string' ? DiscountCode.create({ id: code, code }) : code),
                }),
            }),
            fail: () => reject(new Error('No connection')),
        });
    }));
    const context = { isComplete: () => true, organization: { meta: OrganizationMetaData.create({}) }, optionalAuthenticatedServer: { request } };
    const webshopManager: WebshopManager = reactive<any>(new WebshopManager(context as any, { config: {} } as any, webshop));
    const manager: CheckoutManager = reactive<any>(new CheckoutManager(webshopManager));
    return { manager, webshopManager, requests, getCodes: () => manager.checkout.discountCodes.map(c => c.code) };
}

const waitForRequests = (requests: unknown[], count: number) => vi.waitFor(() => expect(requests).toHaveLength(count));

test('a code that is applied while the customer is loading is not lost', async () => {
    const { manager, requests, getCodes } = setup();

    const update = manager.updateCustomer();
    const apply = manager.applyCode('SUMMER');
    await waitForRequests(requests, 1);
    requests[0].respond([]);
    await waitForRequests(requests, 2);

    const secondUpdate = manager.updateCustomer();
    expect(requests[1].codes).toEqual(['SUMMER']);
    requests[1].respond(['SUMMER']);
    await waitForRequests(requests, 3);
    expect(requests[2].codes).toEqual(['SUMMER']);
    requests[2].respond(['SUMMER']);

    expect(await update).toBe(true);
    expect(await apply).toBe(true);
    expect(await secondUpdate).toBe(true);
    expect(getCodes()).toEqual(['SUMMER']);
});

test('a code that is removed during a request does not come back', async () => {
    const { manager, requests, getCodes } = setup();
    const apply = manager.applyCode('SUMMER');
    await waitForRequests(requests, 1);
    requests[0].respond(['SUMMER']);
    await apply;

    const update = manager.updateCustomer();
    await waitForRequests(requests, 2);
    manager.removeCode(manager.checkout.discountCodes[0]);
    requests[1].respond(['SUMMER']);
    await waitForRequests(requests, 3);
    expect(requests[2].codes).toEqual([]);
    requests[2].respond([]);
    await update;
    expect(getCodes()).toEqual([]);
});

test('a failed request does not block the next one', async () => {
    const { manager, requests, getCodes } = setup();
    const update = manager.updateCustomer();
    const apply = manager.applyCode('SUMMER');
    await waitForRequests(requests, 1);
    requests[0].fail();
    expect(await update).toBe(false);
    await waitForRequests(requests, 2);
    requests[1].respond(['SUMMER']);
    expect(await apply).toBe(true);
    expect(getCodes()).toEqual(['SUMMER']);
});

test('the products stay raw after the ordered amounts are loaded, to keep long lists fast', async () => {
    const { manager, webshopManager, requests } = setup();
    const before = webshopManager.webshop;
    const update = manager.updateCustomer();
    await waitForRequests(requests, 1);
    requests[0].respond([], 2);
    await update;

    const webshop = toRaw(webshopManager.webshop);
    expect(webshop).not.toBe(toRaw(before));
    expect(webshop.orderedAmounts.map(a => a.amount)).toEqual([2]);
    expect(isReactive(webshop.products)).toBe(false);
    expect(isReactive(webshop.meta)).toBe(false);
});

test('a code that is applied automatically does not come back after removing it', async () => {
    const { manager, webshopManager, requests, getCodes } = setup();
    const load = async (codes: string[]) => {
        const count = requests.length + 1;
        const update = manager.updateCustomer();
        await waitForRequests(requests, count);
        requests[count - 1].respond(codes);
        await update;
    };
    await load(['STUDENT']);
    expect(getCodes()).toEqual(['STUDENT']);

    manager.removeCode(manager.checkout.discountCodes[0]);
    await load(['STUDENT']);
    expect(getCodes()).toEqual([]);
    expect(toRaw(webshopManager.webshop).orderedAmounts).toHaveLength(1);

    // Unless the customer enters it again
    const apply = manager.applyCode('STUDENT');
    await waitForRequests(requests, 3);
    requests[2].respond(['STUDENT']);
    expect(await apply).toBe(true);
});

test('a product that is unlocked now can be hidden again', async () => {
    const { manager, webshopManager, requests } = setup({ hidden: true });
    const isVisible = () => webshopManager.webshop.products.some(p => !p.hidden);
    const productId = webshopManager.webshop.products[0].id;
    expect(isVisible()).toBe(false);

    const load = async (codes: DiscountCode[]) => {
        const count = requests.length + 1;
        const update = manager.updateCustomer();
        await waitForRequests(requests, count);
        requests[count - 1].respond(codes);
        await update;
    };
    await load([DiscountCode.create({ code: 'STUDENT', unlockedProductIds: [productId] })]);
    expect(isVisible()).toBe(true);
    expect(webshopManager.hasHiddenProducts).toBe(true);

    // The code is used up
    await load([]);
    expect(isVisible()).toBe(false);
});
