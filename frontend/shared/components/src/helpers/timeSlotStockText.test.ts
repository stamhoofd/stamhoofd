import { WebshopTimeSlot } from '@stamhoofd/structures';
import { expect, test } from 'vitest';

import { timeSlotStockText } from './timeSlotStockText.ts';

function createTimeSlot(limits: Partial<WebshopTimeSlot>) {
    return WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 4, 12)), ...limits });
}

test('counts persons when the time slot limits persons', () => {
    expect(timeSlotStockText(createTimeSlot({ maxPersons: 10, usedPersons: 9 }))).toBe('Nog 1 persoon');
    expect(timeSlotStockText(createTimeSlot({ maxPersons: 10, usedPersons: 4 }))).toBe('Nog 6 personen');
});

test('counts places when the time slot only limits orders', () => {
    expect(timeSlotStockText(createTimeSlot({ maxOrders: 5, usedOrders: 4 }))).toBe('Nog 1 plaats');
    expect(timeSlotStockText(createTimeSlot({ maxOrders: 5, usedOrders: 2 }))).toBe('Nog 3 plaatsen');
});

test('has no text for a time slot without a limit', () => {
    expect(timeSlotStockText(createTimeSlot({}))).toBeNull();
});
