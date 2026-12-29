import type { Company } from '../Company.js';
import type { PaymentConfiguration } from '../PaymentConfiguration.js';
import { PaymentMethod } from '../PaymentMethod.js';

export function hasCompanyNumber(company: Company | null | undefined) {
    return !!company?.companyNumber || !!company?.VATNumber;
}

/**
 * Stamhoofd only accepts transfers and purchase orders from companies with a company number.
 */
export function getCompanyPaymentConfiguration(
    configuration: PaymentConfiguration,
    company: Company | null | undefined,
) {
    if (hasCompanyNumber(company)) {
        return configuration;
    }
    const filtered = configuration.clone();
    filtered.paymentMethods = filtered.paymentMethods.filter((m) => m !== PaymentMethod.Transfer);
    return filtered;
}
