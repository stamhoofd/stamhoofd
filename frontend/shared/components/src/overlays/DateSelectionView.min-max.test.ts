import { Formatter } from '@stamhoofd/utility';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import DateSelectionView from './DateSelectionView.vue';

const originalTimezone = Formatter.timezone;

afterEach(() => {
    Formatter.timezone = originalTimezone;
});

function renderView(time: { hours: number; minutes: number; seconds: number } | null) {
    render(DateSelectionView, {
        props: {
            selectedDay: new Date(Date.UTC(2024, 7, 3, 12, 0, 0)),
            // 1 August 2024 14:00 until 5 August 2024 14:00
            min: new Date(Date.UTC(2024, 7, 1, 14, 0, 0)),
            max: new Date(Date.UTC(2024, 7, 5, 14, 0, 0)),
            time,
            setDate: vi.fn(),
            onClose: vi.fn(),
        },
        global: {
            stubs: {
                ContextMenuView: { template: '<div><slot /></div>' },
            },
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                } as any,
            },
        },
    });
}

function enabledDays() {
    return [...document.querySelectorAll<HTMLButtonElement>('.row button:not(.other-month)')]
        .filter(button => !button.disabled)
        .map(button => Number(button.textContent!.trim()));
}

test.each([
    ['without time', null],
    ['with a start time before min', { hours: 0, minutes: 0, seconds: 0 }],
    ['with an end time after max', { hours: 23, minutes: 59, seconds: 59 }],
])('days of min and max stay selectable %s', (_, time) => {
    Formatter.timezone = 'UTC';
    renderView(time);
    expect(enabledDays()).toEqual([1, 2, 3, 4, 5]);
});
