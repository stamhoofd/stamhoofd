import { Storage } from '@stamhoofd/frontend-storage/Storage';
import type { StripeAccount } from '@stamhoofd/structures';

/**
 * What Stripe asks for. A refused requirement counts as another one than the same requirement without a refusal.
 */
export function getOpenRequirements(account: StripeAccount): string[] {
    const { requirements, future_requirements } = account.meta;
    return [
        ...account.missingRequirements,
        ...[...requirements.errors, ...future_requirements.errors].map(e => `${e.requirement}:${e.code}`),
    ];
}

function getKey(accountId: string) {
    return `stripe-visit-${accountId}`;
}

/** Remember what was open before going to Stripe, to know what was added when coming back. */
export async function saveStripeVisit(account: StripeAccount) {
    // The form asks for everything the first time, so what is open afterwards was added
    const open = account.meta.details_submitted ? getOpenRequirements(account) : [];
    await Storage.keyValue.setItem(getKey(account.id), JSON.stringify(open));
}

/** Only returned once, so reloading the page doesn't send anybody to Stripe again. */
export async function takeStripeVisit(accountId: string): Promise<string[] | null> {
    const key = getKey(accountId);
    const json = await Storage.keyValue.getItem(key);
    if (!json) {
        return null;
    }
    await Storage.keyValue.removeItem(key);
    return JSON.parse(json) as string[];
}
