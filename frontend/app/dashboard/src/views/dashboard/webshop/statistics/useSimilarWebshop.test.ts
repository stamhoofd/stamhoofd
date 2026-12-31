import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, Platform, PrivateWebshop, Product, TranslatedString, WebshopMetaData, WebshopPreview } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { shallowRef } from 'vue';
import { WebshopManager } from '../WebshopManager';
import { useSimilarWebshop } from './useSimilarWebshop';

afterEach(() => {
    vi.restoreAllMocks();
});

function createWebshop(name: string, year: number, articles: string[]) {
    const meta = WebshopMetaData.create({ name: TranslatedString.create(name) });
    return {
        preview: WebshopPreview.create({ id: crypto.randomUUID(), meta, createdAt: new Date(Date.UTC(year, 5, 1)) }),
        webshop: PrivateWebshop.create({ meta, products: articles.map(name => Product.create({ name: TranslatedString.create(name) })) }),
    };
}

/** Returns the name of the webshop that is found, with the other webshops from new to old. */
async function findName(current: ReturnType<typeof createWebshop>, others: ReturnType<typeof createWebshop>[]) {
    vi.spyOn(WebshopManager.prototype, 'loadWebshop').mockImplementation(async function (this: WebshopManager) {
        return others.find(({ preview }) => preview.id === this.preview.id)!.webshop;
    });
    let similar!: ReturnType<typeof useSimilarWebshop>;
    render({
        setup() {
            similar = useSimilarWebshop(shallowRef(others.map(({ preview }) => preview)));
            return () => null;
        },
    }, { global: { provide: { $context: new SessionContext(Organization.create({}), Platform.create({})) } } });
    await similar.findSimilarWebshop(current.webshop, current.preview.createdAt);
    return others.find(({ preview }) => preview.id === similar.similarWebshopId.value)?.preview.meta.name.toString();
}

test('[Regression] finds the webshop of last year when only the articles of an older year are the same', async () => {
    expect(await findName(createWebshop('Fuif 2026', 2026, ['Ticket', 'Drankkaart']), [
        createWebshop('Fuif 2025', 2025, ['Early bird', 'Vroege vogel', 'Ticket']),
        createWebshop('Fuif 2024', 2024, ['Ticket', 'Drankkaart']),
    ])).toBe('Fuif 2025');
});

test('does not find a newer webshop of another event', async () => {
    // Both names have as much in common with this one, so the newest is tried first
    expect(await findName(createWebshop('Toneel 2026', 2026, ['Ticket']), [
        createWebshop('Toneel volwassenen 2025', 2025, ['Abonnement']),
        createWebshop('Toneel jeugd 2024', 2024, ['Ticket']),
    ])).toBe('Toneel jeugd 2024');
});

test('finds nothing when no webshop has the same articles', async () => {
    expect(await findName(createWebshop('Verkoop 2026', 2026, ['Wafels']), [
        createWebshop('Verkoop 2025', 2025, ['Wijn']),
    ])).toBeUndefined();
});
