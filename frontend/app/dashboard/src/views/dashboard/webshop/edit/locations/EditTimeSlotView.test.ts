import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import { PrivateWebshop, WebshopTimeSlot } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import EditTimeSlotView from './EditTimeSlotView.vue';

function renderView({ timeSlot, isNew }: { timeSlot: WebshopTimeSlot; isNew: boolean }) {
    render(EditTimeSlotView, {
        props: {
            timeSlot,
            isNew,
            webshop: PrivateWebshop.create({}),
            saveHandler: vi.fn(),
        },
        global: {
            components: { STErrorsDefault, STInputBox },
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                    pluralText: Formatter.pluralText.bind(Formatter),
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
                longPress: {},
            },
        },
    });
}

function remainingLines() {
    return [...document.querySelectorAll('p.style-description')].map(p => p.textContent?.trim());
}

test('a new time slot without limits shows no remaining orders or persons', () => {
    renderView({
        timeSlot: WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 18, 12)) }),
        isNew: true,
    });

    expect(remainingLines()).toEqual([]);
});

test('a time slot with partly used limits shows what remains', () => {
    renderView({
        timeSlot: WebshopTimeSlot.create({
            date: new Date(Date.UTC(2030, 4, 18, 12)),
            maxOrders: 20,
            usedOrders: 8,
            maxPersons: 50,
            usedPersons: 15,
        }),
        isNew: false,
    });

    expect(remainingLines()).toEqual([
        $t('%12q', { count: '12 bestellingen' }),
        $t('%12q', { count: '35 ' + $t('%12R') }),
    ]);
});

test('a time slot with one order and one person left uses the singular', () => {
    renderView({
        timeSlot: WebshopTimeSlot.create({
            date: new Date(Date.UTC(2030, 4, 18, 12)),
            maxOrders: 20,
            usedOrders: 19,
            maxPersons: 50,
            usedPersons: 49,
        }),
        isNew: false,
    });

    expect(remainingLines()).toEqual([
        $t('%12q', { count: $t('%tN', { singular: 'bestelling' }) }),
        $t('%12q', { count: $t('%tN', { singular: $t('%12P') }) }),
    ]);
});

test('a full time slot shows that nothing remains', () => {
    renderView({
        timeSlot: WebshopTimeSlot.create({
            date: new Date(Date.UTC(2030, 4, 18, 12)),
            maxOrders: 20,
            usedOrders: 20,
        }),
        isNew: false,
    });

    expect(remainingLines()).toEqual([$t('%12q', { count: '0 bestellingen' })]);
});

test('the remaining orders follow the limit while it is edited', async () => {
    renderView({
        timeSlot: WebshopTimeSlot.create({
            date: new Date(Date.UTC(2030, 4, 18, 12)),
            maxOrders: 20,
            usedOrders: 8,
        }),
        isNew: false,
    });

    const maxOrdersInput = document.querySelector('.number-input input') as HTMLInputElement;
    expect(maxOrdersInput.value).toBe('20');
    await userEvent.fill(maxOrdersInput, '30');
    await userEvent.tab();

    await vi.waitFor(() => expect(remainingLines()).toEqual([$t('%12q', { count: '22 bestellingen' })]));
});

test('a time slot with unused limits shows no remaining orders or persons', () => {
    renderView({
        timeSlot: WebshopTimeSlot.create({
            date: new Date(Date.UTC(2030, 4, 18, 12)),
            maxOrders: 20,
            maxPersons: 50,
        }),
        isNew: false,
    });

    expect(remainingLines()).toEqual([]);
});
