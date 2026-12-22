import '../../.storybook/preview.scss';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import STTitle from './STTitle.vue';

test('renders a heading without class attribute, so the automatic view styles apply', () => {
    const screen = render(STTitle, { slots: { default: () => 'Leden' } });
    const heading = screen.container.querySelector('h1')!;

    expect(heading.textContent).toBe('Leden');
    expect(heading.hasAttribute('class')).toBe(false);
});

test.each([
    [1, 'medium', 26],
    [1, 'large', 28],
    [2, 'medium', 16],
    [2, 'large', 24],
] as const)('has the title font of level %i (%s) outside the main of a view', async (level, size, fontSize) => {
    // Desktop, because the large titles are smaller on phones
    const { innerWidth, innerHeight } = window;
    await page.viewport(1024, 800);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));

    const screen = render(STTitle, { props: { level, size }, slots: { default: () => 'Kapoenen' } });
    const style = getComputedStyle(screen.container.querySelector(`h${level}`)!);

    expect(style.fontSize).toBe(`${fontSize}px`);
    expect(style.fontWeight).toBe('600');
});

test('renders the prefix before the heading and the suffix inside it', () => {
    const screen = render(STTitle, {
        props: { level: 2, prefix: 'Groep' },
        slots: { default: () => 'Kapoenen', suffix: () => '24' },
    });

    const prefix = screen.container.querySelector('aside.style-title-prefix')!;
    expect(prefix.textContent?.trim()).toBe('Groep');
    expect(prefix.nextElementSibling?.tagName).toBe('H2');
    expect(screen.container.querySelector('h2 > .title-suffix')?.textContent).toBe('24');
});

test.each([1, 2, 3] as const)('leaves a visible gap before the suffix on level %i', (level) => {
    const screen = render(STTitle, {
        props: { level },
        slots: {
            default: () => h('span', 'Kapoenen'),
            suffix: () => '24 leden',
            ...(level === 2 ? { actions: () => h('button', 'Toevoegen') } : {}),
        },
    });

    const title = screen.container.querySelector('span')!;
    const suffix = screen.container.querySelector('.title-suffix')!;
    expect(suffix.getBoundingClientRect().left).toBeGreaterThan(title.getBoundingClientRect().right);
});

test('puts actions next to the title', () => {
    const screen = render(STTitle, {
        props: { level: 2, size: 'large' },
        attrs: { 'data-testid': 'title' },
        slots: {
            default: () => 'Verantwoordelijkheden',
            actions: () => h('button', { type: 'button' }, 'Toevoegen'),
        },
    });

    const heading = screen.getByTestId('title').element();
    expect(heading.className).toBe('larger style-with-button');
    expect(heading.querySelector(':scope > div:last-child > button')).not.toBeNull();
});

test('ignores the actions slot outside level 2, because only h2 has styles for it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const screen = render(STTitle, {
        props: { level: 1 },
        slots: {
            default: () => 'Leden',
            actions: () => h('button', { type: 'button' }, 'Toevoegen'),
        },
    });

    const heading = screen.container.querySelector('h1')!;
    expect(heading.hasAttribute('class')).toBe(false);
    expect(heading.querySelector('button')).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
});

test('shows actions that the parent only adds later, such as Wissen once there are filters', async () => {
    const showActions = ref(false);
    const Parent = defineComponent({
        setup() {
            return () => h(STTitle, { level: 2 }, {
                default: () => 'Filters',
                ...(showActions.value ? { actions: () => h('button', 'Wissen') } : {}),
            });
        },
    });
    const screen = render(Parent);
    expect(screen.container.querySelector('button')).toBeNull();

    showActions.value = true;
    await nextTick();

    expect(screen.container.querySelector('h2 button')?.textContent).toBe('Wissen');
    expect(screen.container.querySelector('h2')!.classList.contains('style-with-button')).toBe(true);
});

test('centers the actions on the first line of a title that wraps', () => {
    const screen = render(() => h('div', { class: 'st-view', style: 'width: 240px' }, [
        h('main', [
            h(STTitle, { level: 2, size: 'large' }, {
                default: () => 'Actieve filters van deze lijst',
                actions: () => h('button', { type: 'button' }, 'Wissen'),
            }),
        ]),
    ]));
    const title = screen.container.querySelector('h2 > div:first-child')!;
    const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
    const button = screen.getByRole('button', { name: 'Wissen' }).element().getBoundingClientRect();

    expect(title.getBoundingClientRect().height).toBeGreaterThan(lineHeight * 1.5);
    expect((button.top + button.bottom) / 2).toBeCloseTo(title.getBoundingClientRect().top + lineHeight / 2, 0);
});
