import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import type { BaseOrganization, PaymentCustomer } from '@stamhoofd/structures';
import { PaymentMethod } from '@stamhoofd/structures';
import { getCompanyPaymentConfiguration, hasCompanyNumber } from '@stamhoofd/structures/billing/companyPaymentMethods.js';
import { CREDITS_FEATURE_FLAG } from '@stamhoofd/structures/billing/CreditBalance.js';

/**
 * Credits and purchase orders are only used to pay Stamhoofd for now. Same rules as CreditService and
 * ProFormaInvoiceService in the API.
 */
export function useCreditsEnabled() {
    const platform = usePlatform();
    const getFeatureFlag = useFeatureFlag();

    /** Credits that were bought already can be used here, also when new ones can't be bought */
    function isStamhoofd(sellingOrganization: BaseOrganization) {
        return STAMHOOFD.userMode === 'organization'
            && sellingOrganization.id === platform.value.membershipOrganizationId;
    }

    /** Whether new credits can be bought */
    function areCreditsEnabled(sellingOrganization: BaseOrganization) {
        return isStamhoofd(sellingOrganization)
            && sellingOrganization.meta.registrationPaymentConfiguration.enableCredits
            // Only while testing with a few buyers
            && getFeatureFlag(CREDITS_FEATURE_FLAG);
    }

    /** Whether pro forma invoices that were requested already can be paid */
    function canUseProFormaInvoices(sellingOrganization: BaseOrganization) {
        return isStamhoofd(sellingOrganization) && sellingOrganization.meta.invoicesEnabled;
    }

    /** Whether new pro forma invoices can be requested */
    function areProFormaInvoicesEnabled(sellingOrganization: BaseOrganization) {
        return areCreditsEnabled(sellingOrganization)
            && canUseProFormaInvoices(sellingOrganization)
            && sellingOrganization.meta.registrationPaymentConfiguration.paymentMethods.includes(PaymentMethod.Transfer);
    }

    function canRequestProFormaInvoice(sellingOrganization: BaseOrganization, customer: PaymentCustomer | null) {
        return areProFormaInvoicesEnabled(sellingOrganization) && hasCompanyNumber(customer?.company);
    }

    /** Same rules as OrganizationCheckoutService.getPaymentConfiguration in the API */
    function getPaymentConfiguration(sellingOrganization: BaseOrganization, customer: PaymentCustomer | null) {
        const configuration = sellingOrganization.meta.registrationPaymentConfiguration;
        return isStamhoofd(sellingOrganization) ? getCompanyPaymentConfiguration(configuration, customer?.company) : configuration;
    }

    return { isStamhoofd, areCreditsEnabled, canUseProFormaInvoices, areProFormaInvoicesEnabled, canRequestProFormaInvoice, getPaymentConfiguration };
}
