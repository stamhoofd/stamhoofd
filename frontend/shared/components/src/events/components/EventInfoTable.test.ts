import { Address, Event, EventLocation, EventMeta, Group, GroupSettings, Platform, TranslatedString } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import EventInfoTable from './EventInfoTable.vue';

const past = new Date('2027-01-01T10:00:00Z');
const future = new Date('2027-05-01T10:00:00Z');
const end = new Date('2027-06-15T10:00:00Z');

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-01T10:00:00Z') });
});

afterEach(() => {
    vi.useRealTimers();
});

function renderRows(meta: Partial<EventMeta>, settings?: Partial<GroupSettings>) {
    const event = Event.create({
        name: TranslatedString.create('Weekend aan zee'),
        startDate: new Date('2027-07-02T16:00:00Z'),
        endDate: new Date('2027-07-04T14:00:00Z'),
        meta: EventMeta.create(meta),
        group: settings ? Group.create({ settings: GroupSettings.create(settings) }) : null,
    });
    const { container } = render(EventInfoTable, {
        props: { event },
        global: {
            mocks: { $t: (globalThis as any).$t, capitalizeFirstLetter: Formatter.capitalizeFirstLetter.bind(Formatter) },
            provide: { $context: { organization: null, platform: Platform.create({}) }, stamhoofd_app: 'registration' },
        },
    });
    return Object.fromEntries([...container.querySelectorAll('dl > div')].map(row => [row.querySelector('dt')!.textContent!.trim(), row.querySelector('dd')!.textContent!.trim()]));
}

test.each([
    [{}, 'Open'],
    [{ registrationEndDate: end }, 'Kan tot 15 juni om 12:00'],
    [{ registrationStartDate: past, registrationEndDate: past }, 'Gesloten'],
    [{ registrationStartDate: future }, 'Vanaf 1 mei om 12:00'],
    [{ registrationStartDate: future, registrationEndDate: end }, 'Van 1 mei om 12:00 tot 15 juni om 12:00'],
])('tells when members can register: %o', (settings, text) => {
    expect(renderRows({}, settings)['Inschrijven']).toContain(text);
});

test('shows the address of a location without a name', () => {
    const address = Address.create({ street: 'Duinenstraat', number: '147', postalCode: '8450', city: 'Bredene', country: Country.Belgium });

    expect(renderRows({ location: EventLocation.create({ name: '', address }) })['Waar']).toContain('Duinenstraat 147');
});

test('shows the ages without age groups, and no row when anyone can come', () => {
    expect(renderRows({ minAge: 6, maxAge: 10 }, {})['Voor wie']).toContain('Tussen 6 en 10 jaar');
    expect(renderRows({}, {})).not.toHaveProperty('Voor wie');
});
