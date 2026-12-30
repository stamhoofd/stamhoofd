import '../../.storybook/preview.scss';
import { expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTitle from '../typography/STTitle.vue';
import STSeparator from './STSeparator.vue';
import STView from './STView.vue';

test('is a separator for assistive technology', () => {
    const screen = render(STSeparator);

    expect(screen.getByRole('separator').element().tagName).toBe('HR');
});

test('draws the same line outside a view as a legacy hr in a view', () => {
    const screen = render(() => h('div', [
        h('div', { style: 'width: 300px' }, [h(STSeparator)]),
        h('div', { class: 'st-view' }, [h('main', [h('hr', { class: 'legacy' })])]),
    ]));
    const separator = screen.getByRole('separator').first().element();
    const legacy = screen.container.querySelector('hr.legacy')!;

    for (const property of ['height', 'background-color', 'border-top-width', 'border-bottom-width', 'border-radius', 'padding']) {
        expect(getComputedStyle(separator).getPropertyValue(property), property).toBe(getComputedStyle(legacy).getPropertyValue(property));
    }
    expect(getComputedStyle(separator).height).toBe('1px');
    expect(separator.getBoundingClientRect().width).toBe(300);
});

test('is as wide as a legacy hr in an STView and gives the next section title room', () => {
    const screen = render(() => h('div', { style: 'height: 600px; display: grid' }, [
        h(STView, { title: 'Kapoenen' }, () => [
            h('p', 'Kinderen van 6 en 7 jaar.'),
            h(STSeparator),
            h(STTitle, { level: 2 }, () => 'Leiding'),
            h('hr', { class: 'legacy' }),
            h('h2', { class: 'legacy' }, 'Lokaal'),
        ]),
    ]));
    const main = screen.container.querySelector('main')!;
    const separator = main.querySelector('hr:not(.legacy)')!;
    const legacy = main.querySelector('hr.legacy')!;

    expect(separator.getBoundingClientRect().left).toBe(legacy.getBoundingClientRect().left);
    expect(separator.getBoundingClientRect().width).toBe(legacy.getBoundingClientRect().width);
    expect(getComputedStyle(separator).margin).toBe(getComputedStyle(legacy).margin);
    expect(getComputedStyle(separator).marginTop).toBe('20px');
    expect(getComputedStyle(main.querySelector('h2:not(.legacy)')!).marginTop).toBe('40px');
    expect(getComputedStyle(main.querySelector('h2.legacy')!).marginTop).toBe('40px');
});

test('smartphoneOnly only shows the line on a phone', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { container } = render(STSeparator, { props: { smartphoneOnly: true } });
    const separator = container.querySelector('hr')!;
    await page.viewport(393, 800);
    expect(separator.offsetHeight).toBe(1);
    await page.viewport(900, 800);
    expect(getComputedStyle(separator).display).toBe('none');
});
