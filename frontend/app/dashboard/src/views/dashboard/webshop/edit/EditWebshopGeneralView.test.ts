import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { Organization, Platform, PrivateWebshop, TranslatedString, WebshopMetaData } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import EditWebshopGeneralView from './EditWebshopGeneralView.vue';

// A winter day, so Brussels is one hour ahead of UTC
const NOW = new Date('2026-01-12T09:30:00.000Z');

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});

afterEach(() => {
    vi.useRealTimers();
});

function renderView(webshop: PrivateWebshop, props: { isCopy?: boolean } = {}) {
    const organization = Organization.create({ name: 'Voorbeeldvereniging' });

    const Wrapper = defineComponent({
        setup() {
            return () => h(EditWebshopGeneralView, {
                webshopManager: { webshop } as any,
                forceType: null,
                ...props,
            });
        },
    });

    render(Wrapper, {
        global: {
            components: { Checkbox, STErrorsDefault, STInputBox, STList, STListItem, STNavigationBar },
            provide: {
                $context: {
                    platform: Platform.create({}),
                    organization,
                    auth: { hasPlatformFullAccess: () => false, hasFullAccess: () => true },
                    authenticatedServer: { request: vi.fn().mockResolvedValue({ data: [] }) },
                },
                $organizationManager: { organization, user: { email: 'beheerder@voorbeeld.test' } },
                stamhoofd_app: 'dashboard',
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                    $isPhone: false,
                    $domains: { getDocs: () => '#' },
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
                color: {},
            },
        },
    });
}

/** The checkbox that closes the webshop automatically on a date. */
function closingDateCheckbox() {
    const label = [...document.querySelectorAll('label')].find(l => l.textContent?.trim() === $t('%QZ'));
    return label!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
}

/** The closing date and time as the fields show them, or null while they are hidden. */
function shownClosingDate() {
    const fields = [...document.querySelectorAll('label')].find(l => l.textContent?.trim() === $t('%Qq'))?.closest('.split-inputs');
    if (!fields) {
        return null;
    }
    const date = [...fields.querySelectorAll('.date-selection-container input + span')].map(span => span.textContent).join(' ');
    return date + ' ' + fields.querySelector<HTMLInputElement>('input[type="time"]')!.value;
}

test('enabling the closing date proposes one month from now at 23:59, not the current moment', async () => {
    renderView(PrivateWebshop.create({ meta: WebshopMetaData.create({ name: TranslatedString.create('Wafelverkoop') }) }));

    closingDateCheckbox().click();

    await expect.poll(shownClosingDate).toBe('12 februari 2026 23:59');
});

test('enabling the closing date again keeps a saved date that is still to come', async () => {
    renderView(PrivateWebshop.create({ meta: WebshopMetaData.create({ name: TranslatedString.create('Wafelverkoop'), availableUntil: new Date('2026-03-01T17:00:00.000Z') }) }));
    await expect.poll(shownClosingDate).toBe('1 maart 2026 18:00');

    closingDateCheckbox().click();
    await expect.poll(shownClosingDate).toBeNull();

    closingDateCheckbox().click();
    await expect.poll(shownClosingDate).toBe('1 maart 2026 18:00');
});

test('enabling the closing date again does not restore a saved date that has passed', async () => {
    renderView(PrivateWebshop.create({ meta: WebshopMetaData.create({ name: TranslatedString.create('Wafelverkoop'), availableUntil: new Date('2025-12-01T17:00:00.000Z') }) }));
    await expect.poll(shownClosingDate).toBe('1 december 2025 18:00');

    closingDateCheckbox().click();
    await expect.poll(shownClosingDate).toBeNull();

    closingDateCheckbox().click();
    await expect.poll(shownClosingDate).toBe('12 februari 2026 23:59');
});

test('a copy only gets a new name in the languages that have one', async ({ onTestFinished }) => {
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, locales: { BE: [Language.Dutch, Language.French] } });
    const name = TranslatedString.create({ [Language.Dutch]: 'Eetfestijn', [Language.French]: '' });
    renderView(PrivateWebshop.create({ meta: WebshopMetaData.create({ name }) }), { isCopy: true });

    const getNames = () => [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')].map(input => input.value).filter(value => value.includes('kopie'));
    await expect.poll(getNames).toEqual([$t('%a1v', { name: 'Eetfestijn' })]);
});
