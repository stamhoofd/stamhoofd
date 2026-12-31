import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { Request } from '@stamhoofd/common-networking';
import type { PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { onBeforeUnmount, ref } from 'vue';
import { isSyncCancelled } from '../repositories/syncProgress';
import { WebshopManager } from '../WebshopManager';
import { getNameWords } from './getNameWords';

/** From 0 (nothing in common) to 1 (the same). */
function getOverlap(a: string[], b: string[]) {
    const left = new Set(a);
    const right = new Set(b);
    return left.size && right.size ? 2 * [...left].filter(value => right.has(value)).length / (left.size + right.size) : 0;
}

export function getNameSimilarity(a: string, b: string) {
    const left = getNameWords(a);
    const right = getNameWords(b);
    // `Spaghetti avond` and `Spaghettiavond` are the same
    return left.length && left.join('') === right.join('') ? 1 : getOverlap(left, right);
}

export function getProductSimilarity(a: PrivateWebshop, b: PrivateWebshop) {
    const getNames = (webshop: PrivateWebshop) => webshop.products.map(product => getNameWords(product.name.toString()).join(' ') || product.name.toString());
    return getOverlap(getNames(a), getNames(b));
}

/**
 * Finds an earlier webshop that looks like this one, such as the one of last year: a similar name and at least half of
 * the articles in common. A newer webshop with the same name goes first, because articles can change every year.
 */
export function useSimilarWebshop(webshops: Readonly<Ref<WebshopPreview[]>>) {
    const context = useContext();
    const similarWebshopId = ref<string | null>(null);
    /** The other webshops of the same event, with the newest first. */
    let nextWebshopIds: string[] = [];
    let manager: WebshopManager | null = null;
    let closed = false;

    /** Also for when nothing was sold in the webshop that was found. */
    function chooseNextWebshop() {
        similarWebshopId.value = nextWebshopIds.shift() ?? null;
    }

    async function findSimilarWebshop(webshop: PrivateWebshop, createdAt: Date) {
        const candidates = webshops.value
            .filter(other => other.createdAt < createdAt)
            .map(preview => ({ preview, similarity: getNameSimilarity(webshop.meta.name.toString(), preview.meta.name.toString()) }))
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
                    nextWebshopIds = candidates
                        .filter(candidate => getNameSimilarity(candidate.preview.meta.name.toString(), preview.meta.name.toString()) === 1)
                        .map(candidate => candidate.preview.id);
                    chooseNextWebshop();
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

    return { similarWebshopId, findSimilarWebshop, chooseNextWebshop };
}
