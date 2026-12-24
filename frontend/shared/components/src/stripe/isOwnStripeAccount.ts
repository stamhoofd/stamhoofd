import type { StripeAccount } from '@stamhoofd/structures';

/**
 * The organization manages the account in its own Stripe login and pays the prices of Stripe, while accounts are
 * normally created and managed through us.
 */
export function isOwnStripeAccount(account: StripeAccount) {
    return account.meta.type === 'standard' && STAMHOOFD.STRIPE_CONNECT_METHOD === 'express';
}

/**
 * An account that the organization manages itself can have the same name as another account.
 */
export function getStripeAccountLabel(account: StripeAccount) {
    const name = account.name || $t('%e');
    return isOwnStripeAccount(account) ? `${name} (${$t('eigen beheer')})` : name;
}
