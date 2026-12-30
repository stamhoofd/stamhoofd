import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { Request } from '@stamhoofd/common-networking';
import type { PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { StringCompare } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { onBeforeUnmount, ref } from 'vue';
import { isSyncCancelled } from '../repositories/syncProgress';
import { WebshopManager } from '../WebshopManager';

/** The words of a name, without years and other numbers: `Toneel 2027` and `Toneel 2026` are the same. */
function getWords(name: string) {
    return StringCompare.normalize(name).split(/[^\p{L}\p{N}]+/u).filter(word => word && !/\d/.test(word));
}

/** From 0 (nothing in common) to 1 (the same). */
function getOverlap(a: string[], b: string[]) {
    const left = new Set(a);
    const right = new Set(b);
    return left.size && right.size ? 2 * [...left].filter(value => right.has(value)).length / (left.size + right.size) : 0;
}

export function getNameSimilarity(a: string, b: string) {
    const left = getWords(a);
    const right = getWords(b);
    // `Spaghetti avond` and `Spaghettiavond` are the same
    return left.length && left.join('') === right.join('') ? 1 : getOverlap(left, right);
}

export function getProductSimilarity(a: PrivateWebshop, b: PrivateWebshop) {
    const getNames = (webshop: PrivateWebshop) => webshop.products.map(product => getWords(product.name).join(' ') || product.name);
    return getOverlap(getNames(a), getNames(b));
}

/**
 * Finds an earlier webshop that looks like this one, such as the one of last year: a similar name and at least half of
 * the articles in common.
 */
export function useSimilarWebshop(webshops: Readonly<Ref<WebshopPreview[]>>) {
    const context = useContext();
    const similarWebshopId = ref<string | null>(null);
    let manager: WebshopManager | null = null;
    let closed = false;

    async function findSimilarWebshop(webshop: PrivateWebshop, createdAt: Date) {
        const candidates = webshops.value
            .filter(other => other.createdAt < createdAt)
            .map(preview => ({ preview, similarity: getNameSimilarity(webshop.meta.name, preview.meta.name) }))
            .filter(({ similarity }) => similarity >= 0.5)
            // Keeps the newest first when the names are equally similar
            .sort((a, b) => b.similarity - a.similarity)
            // Every candidate has to be downloaded to know its articles
            .slice(0, 3);

        for (const { preview, similarity } of candidates) {
            if (closed) {
                return;
            }
            manager = new WebshopManager(context.value, preview);
            const signal = manager.syncSignal;
            try {
                // Not the offline copy: that can be old, and would replace the webshop in the menu
                const products = getProductSimilarity(webshop, await manager.loadWebshop(false));
                if (!closed && products >= 0.5 && similarity + products >= 1.5) {
                    similarWebshopId.value = preview.id;
                    return;
                }
            } catch (error) {
                if (!isSyncCancelled(signal, error) && !Request.isNetworkError(error as Error)) {
                    reportCaughtException('browser.dashboard.webshop_statistics_view')(error);
                }
            } finally {
                manager.closeDatabase();
            }
        }
    }

    onBeforeUnmount(() => {
        closed = true;
        manager?.closeDatabase();
    });

    return { similarWebshopId, findSimilarWebshop };
}
