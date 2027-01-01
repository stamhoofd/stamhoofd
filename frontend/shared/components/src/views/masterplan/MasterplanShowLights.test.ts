import { SeatingMasterplanElement, SeatingMasterplanElementType } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';

import MasterplanShowLights from './MasterplanShowLights.vue';

const element = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.ShowLights, width: 300, height: 200 });

function renderLights(animated: boolean) {
    const Drawing = defineComponent(() => () => h('svg', { width: 300, height: 200, viewBox: '-150 -100 300 200' }, [h(MasterplanShowLights, { element, dark: false, animated })]));
    const { container } = render(Drawing);
    return { svg: container.querySelector('svg')!, getBeams: () => [...container.querySelectorAll('path')].map(p => p.getAttribute('transform')).join() };
}

test('the beams only move when they are animated', async () => {
    const still = renderLights(false);
    const moving = renderLights(true);
    const start = still.getBeams();
    await expect.poll(moving.getBeams).not.toBe(start);
    expect(still.getBeams()).toBe(start);
});

test('only the part at the lamps can be clicked, so the stage below the beams can be selected too', () => {
    const { svg } = renderLights(false);
    const { left, top } = svg.getBoundingClientRect();
    const isHit = (y: number) => document.elementFromPoint(left + 150, top + y)?.closest('g') !== null;
    expect(isHit(20)).toBe(true);
    expect(isHit(150)).toBe(false);
});
