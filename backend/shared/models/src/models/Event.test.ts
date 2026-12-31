import { TranslatedString } from '@stamhoofd/structures';

import { EventFactory } from '../factories/EventFactory.js';
import { Event } from './Event.js';

describe('Event.searchIndex', () => {
    it('holds the name in every language after every save', async () => {
        const event = await new EventFactory({ name: 'Zomerkamp' }).create();
        expect(event.searchIndex).toBe('Zomerkamp');

        event.name = new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' });
        await event.save();
        expect((await Event.getByID(event.id))!.searchIndex).toBe('Summer camp\nZomerkamp');

        event.name = new TranslatedString({ nl: 'Kamp', en: 'Kamp', fr: 'Camp' });
        await event.save();
        expect((await Event.getByID(event.id))!.searchIndex).toBe('Camp\nKamp');
    });

    it('does not depend on the order of the languages, so saving without changes writes nothing', async () => {
        const event = await new EventFactory({
            name: new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' }),
        }).create();

        // MySQL returns the languages in another order
        const stored = (await Event.getByID(event.id))!;
        expect(stored.name.languages).toEqual(['en', 'nl']);
        expect(await stored.save()).toBe(false);
    });
});
