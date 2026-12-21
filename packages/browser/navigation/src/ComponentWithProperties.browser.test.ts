import { describe, expect, test } from 'vitest';
import { ComponentWithProperties } from './ComponentWithProperties.js';

describe('ComponentWithProperties.inheritFromDisplayer', () => {
    test('inherits the provides of the displayer, but not its navigation actions', () => {
        const pop = () => Promise.resolve();
        const displayer = new ComponentWithProperties({}, {}, { provide: { reactive_navigation_url: 'leden', reactive_navigation_pop: pop, reactive_navigation_dismiss: pop } });
        const presented = new ComponentWithProperties({});

        presented.inheritFromDisplayer(displayer);

        expect(presented.combinedProvide).toEqual({ reactive_navigation_url: 'leden' });
    });
});
