import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory } from '@stamhoofd/models';
import { PaymentMethod, Product, ProductPrice, RecordCategory, RecordSettings, RecordType, STPackageBundle, TranslatedString, WebshopField } from '@stamhoofd/structures';
import { TestWebshops } from './test-data/TestWebshops.js';
import { WorkerData } from './worker/WorkerData.js';

/**
 * - An app on iOS cannot see the attributes of a page, only its texts. Give every button and field a label that is the
 *   same in every language: the test id of a button, and the test id of the step with a number for a field. They only get
 *   it when the styles are loaded: until then everything is at another place. A file that failed has no rules in Safari.
 * - A blinking cursor and a scrollbar that fades out would make every screenshot different.
 */
const customCode = `
<style>* { caret-color: transparent !important; scrollbar-width: none !important; }</style>
<script>
(function () {
    function setLabel(element, label) {
        if (element.getAttribute('aria-label') !== label) {
            element.setAttribute('aria-label', label);
        }
    }
    function update() {
        if (Array.from(document.querySelectorAll('link[rel=stylesheet]')).some(function (link) { return !link.sheet || link.sheet.cssRules.length === 0; })) {
            return;
        }
        document.querySelectorAll('button[data-testid]').forEach(function (button) {
            setLabel(button, button.dataset.testid);
        });
        ['cart-item-view', 'customer-step'].forEach(function (step) {
            document.querySelectorAll('[data-testid=' + step + '] input:not([type=radio]):not([type=checkbox])').forEach(function (input, index) {
                setLabel(input, step + '-' + index);
            });
        });
        document.querySelectorAll('[data-testid=payment-step] [data-testid=save-button]').forEach(function (button) {
            setLabel(button, 'pay-button');
        });
    }
    new MutationObserver(update).observe(document.documentElement, { childList: true, subtree: true });
    // Also for the styles: this event does not bubble
    document.addEventListener('load', update, { capture: true });
    update();
})();
</script>`;

/**
 * A webshop for the tests with a real keyboard (*.android.spec.ts and *.ios.spec.ts). The product and the contact details
 * have so many questions that the keyboard would cover the last ones.
 */
export async function createPhoneWebshop() {
    const created = await new OrganizationFactory({ name: 'Voetbalclub', packages: [STPackageBundle.Webshops] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const { webshop } = await TestWebshops.create({
        organization: (await Organization.getByID(created.id))!,
        name: 'Clubkledij',
        cartEnabled: true,
        paymentMethods: [PaymentMethod.PointOfSale],
        customDomainPrefix: 'phone',
        customCode,
        buildProducts: () => [
            Product.create({
                name: 'Teamshirt',
                prices: ['Small', 'Medium', 'Large'].map(name => ProductPrice.create({ name, price: 30_0000 })),
                customFields: ['Naam op de rug', 'Rugnummer', 'Ploeg', 'Trainer', 'Opmerking', 'Afhaler'].map(name => WebshopField.create({ name, required: false })),
            }),
            Product.create({ name: 'Drinkfles', prices: [ProductPrice.create({ price: 5_0000 })] }),
        ],
        customerRecordCategory: RecordCategory.create({
            name: TranslatedString.create('Over jou'),
            records: ['Ploeg', 'Trainer', 'Bijnaam', 'Opmerking'].map(name => RecordSettings.create({
                name: TranslatedString.create(name),
                type: RecordType.Text,
                required: false,
            })),
        }),
    });
    return { webshop, url: `https://${webshop.domain!}` };
}
