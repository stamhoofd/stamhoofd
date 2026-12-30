import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import type { BaseOrganization, PaymentCustomer } from '@stamhoofd/structures';
import { PaymentMethod } from '@stamhoofd/structures';
import { getCompanyPaymentConfiguration, hasCompanyNumber } from '@stamhoofd/structures/billing/companyPaymentMethods.js';
import { CREDITS_FEATURE_FLAG } from '@stamhoofd/structures/billing/CreditBalance.js';

/**
 * Credits and purchase orders are only used to pay Stamhoofd for now. Same rules as CreditService.isEnabled and
 * ProFormaInvoiceService.assertEnabled in the API.
 */
export function useCreditsEnabled() {
    const platform = usePlatform();
    const getFeatureFlag = useFeatureFlag();

    function isStamhoofd(sellingOrganization: BaseOrganization) {
        return STAMHOOFD.userMode === 'organization'
            && sellingOrganization.id === platform.value.membershipOrganizationId;
    }

    function areCreditsEnabled(sellingOrganization: BaseOrganization) {
        return isStamhoofd(sellingOrganization)
            && getFeatureFlag(CREDITS_FEATURE_FLAG);
    }

    function areProFormaInvoicesEnabled(sellingOrganization: BaseOrganization) {
        return areCreditsEnabled(sellingOrganization)
            && sellingOrganization.meta.invoicesEnabled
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

    return { areCreditsEnabled, areProFormaInvoicesEnabled, canRequestProFormaInvoice, getPaymentConfiguration };
}
