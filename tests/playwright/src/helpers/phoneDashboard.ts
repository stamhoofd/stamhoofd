import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Address, Company, Permissions, STPackageBundle } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from './worker/WorkerData.js';

/** An organization and its administrator, for the tests of our own app with the real keyboard. */
export async function createPhoneDashboard() {
    const organization = await new OrganizationFactory({ name: 'Voetbalclub', packages: [STPackageBundle.Webshops] }).create();
    organization.meta.companies = [Company.create({
        name: 'Voetbalclub',
        companyNumber: '0403170701',
        legalForm: CompanyLegalForm.Association,
        address: Address.create({ street: 'Demostraat', number: '12', postalCode: '9000', city: 'Gent', country: Country.Belgium }),
    })];
    await organization.save();
    await STPackageService.updateOrganizationPackages(organization.id);
    const email = 'emma@example.com';
    // Only letters: the keyboard of a phone has the numbers behind a button
    const password = 'voetbalwachtwoord';
    await new UserFactory({ organization, email, password, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
    return { organization, email, password };
}

/** The script that tells the app where the backend of this test is. The app normally has this since it was built. */
export async function getAppEnvironment() {
    const response = await fetch(`${WorkerData.urls.api}/frontend-environment`);
    if (!response.ok) {
        throw new Error(`Could not get the environment: ${response.status}`);
    }
    return await response.text();
}
