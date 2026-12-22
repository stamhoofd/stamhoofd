import '../../.storybook/preview.scss';
import { expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STMessageBox from '../feedback/STMessageBox.vue';
import STSection from './STSection.vue';
import STView from './STView.vue';

async function setViewport(width: number) {
    const { innerWidth, innerHeight } = window;
    await page.viewport(width, 800);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
}

function block(testId: string) {
    return h('div', { 'data-testid': testId, 'style': { height: '40px' } });
}

function renderView(sections: () => any) {
    const { container } = render(STView, { props: { title: 'Toegang' }, slots: { default: sections } });
    const get = (selector: string) => container.querySelector(selector)!.getBoundingClientRect();
    return { container, get };
}

test('puts a section title 20 px below the title of the view, like h1 + h2', async () => {
    await setViewport(1024);
    const { get } = renderView(() => h(STSection, { title: 'Beheerders' }, () => block('a')));

    expect(Math.round(get('h2').top - get('main > h1').bottom)).toBe(20);
});

test('puts content without a section title right below the title of the view', async () => {
    await setViewport(1024);
    const { get } = renderView(() => h(STSection, null, () => h(STMessageBox, null, () => 'Melding')));

    expect(Math.round(get('.info-box').top - get('main > h1').bottom)).toBe(0);
});

test('separates sections with a line, 20 px below the content and 40 px above the next title, like hr + h2', async () => {
    await setViewport(1024);
    const { container, get } = renderView(() => [
        h(STSection, null, () => block('a')),
        h(STSection, { title: 'Leiding' }, () => block('b')),
    ]);
    const [first, second] = container.querySelectorAll('section');
    const line = getComputedStyle(second, '::before');

    expect(getComputedStyle(first, '::before').content).toBe('none');
    expect([line.top, line.height]).toEqual(['20px', '1px']);
    expect(Math.round(get('h2').top - get('[data-testid="a"]').bottom)).toBe(61);
});

test('keeps 20 px on both sides of the line before a section without title', async () => {
    await setViewport(1024);
    const { get } = renderView(() => [
        h(STSection, { title: 'Beheerders' }, () => block('a')),
        h(STSection, null, () => block('b')),
    ]);

    expect(Math.round(get('[data-testid="b"]').top - get('[data-testid="a"]').bottom)).toBe(41);
});

test.each([
    [1024, 11],
    [390, 7],
])('at %i px wide, spaces the title %i px from the description, the description 20 px from the content and the content 15 px apart', async (width, belowTitle) => {
    await setViewport(width);
    const { get } = renderView(() => h(STSection, { title: 'Beheerders', description: 'Beheerders kunnen alles aanpassen.' }, () => [
        h(STMessageBox, null, () => 'Melding'),
        block('a'),
    ]));

    expect(Math.round(get('.st-secondary-text').top - get('h2').bottom)).toBe(belowTitle);
    expect(Math.round(get('.info-box').top - get('.st-secondary-text').bottom)).toBe(20);
    expect(Math.round(get('[data-testid="a"]').top - get('.info-box').bottom)).toBe(15);
});

test('spaces the content the same distance below a title without description', async () => {
    await setViewport(1024);
    const { get } = renderView(() => h(STSection, { title: 'Beheerders' }, () => block('a')));

    expect(Math.round(get('[data-testid="a"]').top - get('h2').bottom)).toBe(11);
});

test('is a region named after its title, with the actions in the title', () => {
    const screen = render(STSection, {
        props: { title: 'Beheerders' },
        slots: { default: () => block('a'), actions: () => h('button', { type: 'button' }, 'Toevoegen') },
    });

    const region = screen.getByRole('region', { name: 'Beheerders' });
    expect(region.element().querySelector('h2 button')?.textContent).toBe('Toevoegen');
});

test('is no region without a title', () => {
    const { container } = render(STSection, { slots: { default: () => block('a') } });

    expect(container.querySelector('section')!.hasAttribute('aria-label')).toBe(false);
    expect(container.querySelector('h2')).toBeNull();
});
