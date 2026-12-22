import type { Group } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, Registration, RegistrationFactory } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { StockReservation } from '@stamhoofd/structures';
import { GroupService } from './GroupService.js';
import { RegistrationService } from './RegistrationService.js';

describe('RegistrationService reservations', () => {
    afterEach(() => {
        vitest.restoreAllMocks();
    });

    async function initReservation({
        active,
        reservedUntil,
    }: {
        active: boolean;
        reservedUntil: Date;
    }) {
        const group = await new GroupFactory({}).create();
        const member = await new MemberFactory({}).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        if (!active) {
            registration.registeredAt = null;
        }
        registration.reservedUntil = reservedUntil;
        await registration.save();
        await RegistrationService.scheduleStockUpdateAsync(registration.id);
        return { group, registration };
    }

    async function usedStock(group: Group) {
        await group.refresh();
        return StockReservation.getAmount('GroupPrice', null, group.stockReservations);
    }

    test('frees the stock of an expired reservation and updates the occupancy', async () => {
        const { group, registration } = await initReservation({
            active: false,
            reservedUntil: new Date(Date.now() + 60_000),
        });
        expect(await usedStock(group)).toBe(1);

        // The reservation expires, and the occupancy still counts it
        registration.reservedUntil = new Date(Date.now() - 1000);
        await registration.save();
        group.settings.reservedMembers = 1;
        await group.save();

        await RegistrationService.freeExpiredReservations();

        await registration.refresh();
        expect(registration.reservedUntil).toBeNull();
        expect(await usedStock(group)).toBe(0);
        expect(group.settings.reservedMembers).toBe(0);
    });

    test('keeps the stock of an active registration with an expired reservation', async () => {
        const { group, registration } = await initReservation({
            active: true,
            reservedUntil: new Date(Date.now() - 1000),
        });
        expect(await usedStock(group)).toBe(1);

        await RegistrationService.freeExpiredReservations();

        // The reservation is cleared, so it isn't picked up again
        await registration.refresh();
        expect(registration.reservedUntil).toBeNull();
        expect(await usedStock(group)).toBe(1);
    });

    test('keeps updating the occupancy of other groups when one update fails', async () => {
        const reservations: Awaited<ReturnType<typeof initReservation>>[] = [];
        for (let i = 0; i < 2; i++) {
            const reservation = await initReservation({
                active: false,
                reservedUntil: new Date(Date.now() - 1000),
            });
            reservation.group.settings.reservedMembers = 1;
            await reservation.group.save();
            reservations.push(reservation);
        }

        // The first of these groups that is updated fails
        const groupIds = reservations.map((r) => r.group.id);
        const updateOccupancy = GroupService.updateOccupancy.bind(GroupService);
        let failedGroupId: string | null = null;
        vitest.spyOn(GroupService, 'updateOccupancy').mockImplementation(async (groupId) => {
            if (failedGroupId === null && groupIds.includes(groupId)) {
                failedGroupId = groupId;
                throw new Error('Update failed');
            }
            await updateOccupancy(groupId);
        });

        await RegistrationService.freeExpiredReservations();

        const other = reservations.find((r) => r.group.id !== failedGroupId)!;
        expect(await usedStock(other.group)).toBe(0);
        expect(other.group.settings.reservedMembers).toBe(0);
    });

    test('does not free a reservation that was made again after it expired', async () => {
        const { group, registration } = await initReservation({
            active: false,
            reservedUntil: new Date(Date.now() + 60_000),
        });

        await RegistrationService.freeReservation(registration.id, {
            expiredBefore: new Date(),
        });

        const stored = await Registration.getByID(registration.id);
        expect(stored?.reservedUntil).not.toBeNull();
        expect(await usedStock(group)).toBe(1);
    });
});

describe('RegistrationService.markValid', () => {
    afterEach(() => {
        vitest.restoreAllMocks();
    });

    test('activates the registration when the occupancy update fails', async () => {
        const group = await new GroupFactory({}).create();
        const member = await new MemberFactory({}).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        registration.registeredAt = null;
        registration.reservedUntil = new Date(Date.now() + 60_000);
        await registration.save();

        // Other waiting calls share this update, so they all get its error
        vitest.spyOn(GroupService, 'updateOccupancy').mockRejectedValue(new Error('Update failed'));

        await expect(RegistrationService.markValid(registration.id)).resolves.toBe(true);

        await registration.refresh();
        expect(registration.registeredAt).not.toBeNull();
        expect(registration.reservedUntil).toBeNull();
    });

    test('runs the other side effects when the confirmation email fails', async () => {
        const group = await new GroupFactory({}).create();
        const member = await new MemberFactory({}).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        registration.registeredAt = null;
        registration.sendConfirmationEmail = true;
        await registration.save();

        vitest
            .spyOn(RegistrationService, 'sendEmailTemplate')
            .mockRejectedValue(new Error('Email failed'));
        const updateOccupancy = vitest.spyOn(GroupService, 'updateOccupancy');

        await expect(RegistrationService.markValid(registration.id)).resolves.toBe(true);
        expect(updateOccupancy).toHaveBeenCalledWith(group.id);
    });
});

describe('RegistrationService.updateStock', () => {
    test('waits for the stock to be applied when a newer update replaces it before it starts', async () => {
        const group = await new GroupFactory({}).create();
        const member = await new MemberFactory({}).create();
        const registration = await new RegistrationFactory({ member, group }).create();

        // Keep the stock queue of the registration busy, so both updates wait
        const queue = { queue: 'registration-stock-update', id: registration.id } as const;
        let release!: () => void;
        const released = new Promise<void>((resolve) => {
            release = resolve;
        });
        const blocker = QueueHandler.schedule({ ...queue, handler: () => released });

        const update = RegistrationService.updateStock(registration.id);
        // Replaces the waiting update
        const replacing = RegistrationService.scheduleStockUpdateAsync(registration.id);
        release();

        await update;
        await group.refresh();
        expect(StockReservation.getAmount('GroupPrice', null, group.stockReservations)).toBe(1);

        await Promise.all([blocker, replacing]);
    });
});
