import { ModelEventBus } from './Model.js';

describe('ModelEventBus', () => {
    test('An error of one listener is only thrown after every other listener finished', async () => {
        const bus = new ModelEventBus<string>();
        const error = new Error('Failed');
        let slowFinished = false;

        bus.addListener('failing', () => Promise.reject(error));
        bus.addListener('slow', async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
            slowFinished = true;
        });

        const sent = bus.sendEvent('event').then(
            () => undefined,
            (e: unknown) => ({ e, slowFinished }),
        );

        expect(await sent).toEqual({ e: error, slowFinished: true });
    });

    test('A listener that throws right away also waits for the other listeners', async () => {
        const bus = new ModelEventBus<string>();
        const error = new Error('Failed');
        let slowFinished = false;

        bus.addListener('slow', async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
            slowFinished = true;
        });
        bus.addListener('failing', () => {
            throw error;
        });

        const sent = bus.sendEvent('event').then(
            () => undefined,
            (e: unknown) => ({ e, slowFinished }),
        );

        expect(await sent).toEqual({ e: error, slowFinished: true });
    });

    test('Resolves when every listener succeeds', async () => {
        const bus = new ModelEventBus<string>();
        const received: string[] = [];
        bus.addListener('first', async (value) => {
            received.push(value);
        });
        bus.addListener('second', async (value) => {
            received.push(value);
        });

        await bus.sendEvent('event');
        expect(received).toEqual(['event', 'event']);
    });
});
