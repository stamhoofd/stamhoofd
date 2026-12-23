import type { Company, Organization, User } from '@stamhoofd/structures';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody, StripeBankAccount, StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { MerchantCategoryHelper } from '@stamhoofd/structures/MerchantCategory.js';
import { Formatter } from '@stamhoofd/utility';

/** Longer lists don't tell Stripe more. */
const maximumWebshopNames = 3;

/**
 * The data for a new Stripe account, filled in with what we already know. The administrator checks it in the next steps.
 */
export function createStripeDraft({ organization, company, user, website }: { organization: Organization; company: Company; user: User | null; website: string }): ConnectStripeBody {
    return ConnectStripeBody.create({
        companyId: company.id,
        website,
        category: MerchantCategoryHelper.getDefault(organization.meta.type),
        productDescription: getProductDescription(organization),
        persons: getPersons(company, user),
        bankAccount: getBankAccount(organization, company),
    });
}

function getProductDescription(organization: Organization): string {
    const { name, meta, webshops } = organization;
    const sentences: string[] = [];

    if (meta.packages.useMembers) {
        sentences.push($t('Leden van {name} schrijven zich online in en betalen zo hun lidgeld of deelname aan activiteiten.', { name }));
    }

    const names = webshops.filter(w => !w.isClosed()).slice(0, maximumWebshopNames).map(w => w.meta.name);
    if (names.length) {
        sentences.push($t('{name} verkoopt tickets en producten via webshops, zoals {webshops}.', { name, webshops: Formatter.joinLast(names, ', ', ' ' + $t('%M1') + ' ') }));
    }

    return sentences.join(' ') || $t('{name} ontvangt online betalingen van leden, deelnemers en klanten.', { name });
}

function getPersons(company: Company, user: User | null): StripePerson[] {
    const stakeholders = company.resolvedLegalForm && CompanyLegalFormHelper.getStakeholders(company.resolvedLegalForm);
    if (!stakeholders) {
        return [];
    }
    return [
        StripePerson.create({
            firstName: user?.firstName ?? '',
            lastName: user?.lastName ?? '',
            email: user?.email ?? null,
            isRepresentative: true,
            isDirector: stakeholders !== 'one-person',
        }),
    ];
}

function getBankAccount(organization: Organization, company: Company): StripeBankAccount | null {
    const settings = [
        organization.meta.registrationPaymentConfiguration.transferSettings,
        ...organization.webshops.map(w => w.meta.paymentConfiguration.transferSettings),
    ].find(s => !!s.iban);
    if (!settings?.iban) {
        return null;
    }
    return StripeBankAccount.create({ iban: settings.iban, holderName: settings.creditor || company.name });
}
