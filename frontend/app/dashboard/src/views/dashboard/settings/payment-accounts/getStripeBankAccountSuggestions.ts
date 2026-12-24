import type { Company, Organization } from '@stamhoofd/structures';
import { StripeBankAccount } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import type { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import { Formatter } from '@stamhoofd/utility';

export interface StripeBankAccountSuggestion {
    bankAccount: StripeBankAccount;
    /** Where the organization already uses this bank account. */
    description: string;
}

/** More are only different when an organization often changes its bank account. */
const maximumSuggestions = 4;

/**
 * The bank accounts that the organization already uses in Stamhoofd, starting with those that already receive online payments.
 */
export function getStripeBankAccountSuggestions({ organization, company, mollieAccount, mandates }: {
    organization: Organization;
    company: Company;
    mollieAccount: MollieAccount | null;
    /** How the organization pays its own invoices. */
    mandates: PaymentMandate[];
}): StripeBankAccountSuggestion[] {
    const { transferSettings } = organization.meta.registrationPaymentConfiguration;
    const candidates: { iban: string | null; holderName: string | null; description: string }[] = [
        { iban: mollieAccount?.iban ?? null, holderName: null, description: $t('Gekoppeld aan Mollie') },
        ...(organization.privateMeta?.payconiqAccounts ?? []).map(a => ({ iban: a.iban, holderName: a.name, description: $t('Gekoppeld aan Bancontact Pay') })),
        { iban: transferSettings.iban, holderName: transferSettings.creditor, description: $t('Overschrijvingen van leden') },
        ...organization.webshops.map(({ meta }) => ({
            iban: meta.paymentConfiguration.transferSettings.iban,
            holderName: meta.paymentConfiguration.transferSettings.creditor,
            description: $t('Overschrijvingen van {webshop}', { webshop: meta.name }),
        })),
        ...mandates.map(m => ({ iban: m.details.iban, holderName: m.details.name, description: $t('Betaalt je facturen van Stamhoofd') })),
    ];

    const suggestions = new Map<string, StripeBankAccountSuggestion>();
    for (const { iban, holderName, description } of candidates) {
        const key = iban?.replace(/\s/g, '').toUpperCase();
        // Payment providers can hide a part of the number
        if (!key || !/^[A-Z]{2}\d{2}[A-Z\d]+$/.test(key) || suggestions.has(key)) {
            continue;
        }
        suggestions.set(key, {
            bankAccount: StripeBankAccount.create({ iban: Formatter.iban(key), holderName: holderName || company.name }),
            description,
        });
    }
    return [...suggestions.values()].slice(0, maximumSuggestions);
}
