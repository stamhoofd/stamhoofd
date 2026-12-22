import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, onTestFinished, test, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STButton from './STButton.vue';

test('renders a button that emits click', async () => {
    const click = vi.fn();
    const screen = render(STButton, { props: { onClick: click }, slots: { default: () => 'Opslaan' } });
    const button = screen.getByRole('button', { name: 'Opslaan' });

    expect(button.element().getAttribute('type')).toBe('button');
    await button.click();
    expect(click).toHaveBeenCalledOnce();
});

test.each([
    ['primary', 'medium', 'button st-button primary'],
    ['secondary', 'medium', 'button st-button secundary'],
    ['destructive', 'medium', 'button st-button destructive'],
    ['text', 'medium', 'button st-button text'],
    ['text', 'small', 'button st-button text small'],
] as const)('renders the %s %s variant with the legacy classes and styles', (variant, size, classes) => {
    const screen = render(() => h('div', [
        h(STButton, { variant, size, icon: 'add' }, () => 'Filter'),
        h('button', { class: classes.replace(' st-button', '') + ' legacy', type: 'button' }, [
            h('span', { class: 'icon add' }),
            h('span', 'Filter'),
        ]),
    ]));
    const button = screen.container.querySelector('.st-button')!;
    const legacy = screen.container.querySelector('.legacy')!;

    expect(button.className).toBe(classes);
    for (const property of ['height', 'padding', 'background-color', 'color', 'border-radius', 'font-size']) {
        expect(getComputedStyle(button).getPropertyValue(property), property).toBe(getComputedStyle(legacy).getPropertyValue(property));
    }
    const icon = button.querySelector('.icon.add')!;
    const legacyIcon = legacy.querySelector('.icon')!;
    for (const property of ['width', 'height', 'margin-right']) {
        expect(getComputedStyle(icon).getPropertyValue(property), 'icon ' + property).toBe(getComputedStyle(legacyIcon).getPropertyValue(property));
    }
    expect(getComputedStyle(icon, '::before').fontSize).toBe(getComputedStyle(legacyIcon, '::before').fontSize);
});

test('renders the outline variant with the border, radius and shadow of a dropdown', () => {
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    const screen = render(() => h('div', [
        h(STButton, { variant: 'outline', icon: 'add' }, () => 'Filter'),
        h('button', { class: 'button secundary overlay legacy', type: 'button' }, [
            h('span', { class: 'icon add' }),
            h('span', 'Filter'),
        ]),
    ]));
    const button = screen.container.querySelector('.st-button')!;
    const legacy = screen.container.querySelector('.legacy')!;

    expect(button.className).toBe('button st-button secundary overlay');
    for (const property of ['height', 'background-color', 'color', 'font-size', 'border-color']) {
        expect(getComputedStyle(button).getPropertyValue(property), property).toBe(getComputedStyle(legacy).getPropertyValue(property));
    }
    expect(getComputedStyle(button).borderRadius).toBe('9px');
    expect(getComputedStyle(button).padding).toBe('0px 15px');
    expect(getComputedStyle(button).boxShadow).toContain('inset');
});

test('shows a disabled outline link without a shadow', () => {
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    const screen = render(STButton, { props: { variant: 'outline', href: '/filters', disabled: true }, slots: { default: () => 'Filter' } });

    expect(getComputedStyle(screen.container.querySelector('.st-button')!).boxShadow).toBe('none');
});

test.each([
    ['small', '28px', '16px'],
    ['medium', '36px', '20px'],
    ['large', '40px', '20px'],
] as const)('renders a %s outline button %s high with a %s icon', (size, height, iconSize) => {
    const screen = render(STButton, { props: { variant: 'outline', size, icon: 'plus' }, slots: { default: () => 'Filter' } });
    const button = screen.getByRole('button').element();

    expect(getComputedStyle(button).height).toBe(height);
    expect(getComputedStyle(button.querySelector('.icon')!).height).toBe(iconSize);
});

test('renders an icon button with the icon class and an accessible name', () => {
    const screen = render(STButton, { props: { variant: 'icon', icon: 'trash', label: 'Verwijderen', size: 'small' } });
    const button = screen.getByRole('button', { name: 'Verwijderen' }).element();

    expect(button.classList).toContain('icon');
    expect(button.classList).toContain('trash');
    expect(button.classList).toContain('small');
    expect(button.children).toHaveLength(0);
});

test('adds the legacy full class for a full width', () => {
    const screen = render(STButton, { props: { variant: 'primary', width: 'full' }, slots: { default: () => 'Toepassen' } });

    expect(screen.getByRole('button').element().classList).toContain('full');
});

test('does not emit click while disabled', () => {
    const click = vi.fn();
    const screen = render(STButton, { props: { disabled: true, onClick: click }, slots: { default: () => 'Opslaan' } });
    const button = screen.getByRole('button').element() as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    button.click();
    expect(click).not.toHaveBeenCalled();
});

test('keeps the focus and ignores clicks while loading', async () => {
    const click = vi.fn();
    const submit = vi.fn((event: Event) => event.preventDefault());
    const screen = render(() => h('form', { onSubmit: submit }, [
        h(STButton, { type: 'submit', loading: true, onClick: click }, () => 'Opslaan'),
    ]));
    const button = screen.getByRole('button', { name: 'Opslaan' }).element() as HTMLButtonElement;

    button.focus();
    button.click();

    expect(click).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.querySelector('.spinner-container')).not.toBeNull();
    expect(getComputedStyle(button.querySelector(':scope > span:not(.st-button-spinner)')!).opacity).toBe('0');
});

test('renders a link with an href', () => {
    const screen = render(STButton, { props: { variant: 'text', href: 'https://www.stamhoofd.be' }, slots: { default: () => 'Website' } });
    const link = screen.getByRole('link', { name: 'Website' }).element();

    expect(link.getAttribute('href')).toBe('https://www.stamhoofd.be');
    expect(link.hasAttribute('type')).toBe(false);
    expect(link.classList).toContain('text');
});

test('removes the href of a disabled link', () => {
    const click = vi.fn();
    const screen = render(STButton, { props: { href: 'https://www.stamhoofd.be', disabled: true, onClick: click }, slots: { default: () => 'Website' } });
    const link = screen.container.querySelector('a')!;

    expect(link.hasAttribute('href')).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.getAttribute('role')).toBe('link');
    expect(link.classList).toContain('disabled');
    link.click();
    expect(click).not.toHaveBeenCalled();
});

test('keeps its width with a trailing badge while loading', async () => {
    const { container, rerender } = render(STButton, {
        props: { variant: 'primary' },
        slots: { default: () => 'Opslaan', trailing: () => h('span', { class: 'bubble' }, '3') },
    });
    const button = container.querySelector('button')!;
    const width = button.offsetWidth;

    await rerender({ loading: true });
    expect(button.querySelector('.st-button-spinner')).not.toBeNull();
    expect(button.offsetWidth).toBe(width);
});

test('hides the glyph of an icon button while loading', () => {
    const screen = render(STButton, { props: { variant: 'icon', icon: 'add', label: 'Toevoegen', loading: true } });
    const button = screen.getByRole('button', { name: 'Toevoegen' }).element();

    expect(getComputedStyle(button, '::before').opacity).toBe('0');
    expect(button.querySelector('.spinner-container')).not.toBeNull();
});

async function withTouchScreen(run: () => Promise<void> | void) {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        await run();
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
}

function renderIconButton(props: Record<string, unknown>) {
    const screen = render(() => h('div', { style: 'display: flex; align-items: flex-start; padding: 60px' }, [
        h(STButton, { variant: 'icon', icon: 'arrow-back', label: 'Terug', ...props }),
        h('span', { 'data-testid': 'next' }, 'Leeftijdsgroep'),
    ]));
    return {
        button: screen.container.querySelector('button')!,
        next: screen.container.querySelector('[data-testid="next"]')!,
    };
}

/** Whether a tap at this point lands on the button. */
function hits(button: Element, x: number, y: number) {
    return button.contains(document.elementFromPoint(x, y));
}

test.each([
    // Room for 10 px on the left and 9 px above: the right and bottom grow the rest
    ['small', { top: 9, left: 10 }, 20, [10, 9, 44, 44]],
    ['medium', {}, 24, [10, 10, 44, 44]],
    // Room for 5 px below: the top grows the rest
    ['small', { bottom: 5 }, 20, [12, 19, 44, 44]],
    // Not enough room on both sides of an axis: the touch area stays smaller on that axis
    ['small', { left: 3, right: 5 }, 20, [3, 12, 28, 44]],
] as const)('grows the touch area of a %s icon button with room %o to 44 × 44 px on touch screens, within the room of each side', async (size, touchArea, iconSize, [left, top, width, height]) => {
    const { button, next } = renderIconButton({ size, touchArea });
    const icon = button.getBoundingClientRect();
    const nextLeft = next.getBoundingClientRect().left;
    expect([icon.width, icon.height]).toEqual([iconSize, iconSize]);

    await withTouchScreen(() => {
        const area = button.getBoundingClientRect();
        expect([area.left, area.top, area.width, area.height]).toEqual([icon.left - left, icon.top - top, width, height]);
        // The icon and the layout around it stay in place
        expect(getComputedStyle(button).width).toBe(`${iconSize}px`);
        expect(next.getBoundingClientRect().left).toBe(nextLeft);
        // The 10 px breakout of icon buttons no longer reaches past the touch area
        expect(hits(button, area.left + width / 2, area.top - 1)).toBe(false);
        expect(hits(button, area.left - 1, area.top + height / 2)).toBe(false);
        expect(hits(button, area.left + 1, area.top + 1)).toBe(true);
        expect(hits(button, area.right - 1, area.bottom - 1)).toBe(true);
    });
});

test('keeps the touch area of an icon button without the prop, and on screens without touch', async () => {
    const plain = renderIconButton({ size: 'small' }).button;
    const withProp = renderIconButton({ size: 'small', touchArea: { top: 9 } }).button;
    expect(withProp.getBoundingClientRect().width).toBe(20);

    await withTouchScreen(() => {
        expect(plain.getBoundingClientRect().width).toBe(20);
        expect(plain.hasAttribute('data-touch-area')).toBe(false);
    });
});

test('centers the Android hit animation on the icon, and lets taps through it', async () => {
    document.body.classList.add('web-android');
    try {
        const { button } = renderIconButton({ size: 'small', touchArea: { top: 9, left: 10 } });
        await withTouchScreen(() => {
            const hit = getComputedStyle(button, '::after');
            // From the top left corner of the touch area: the room of that side plus half the 20 px icon
            expect([hit.left, hit.top, hit.width, hit.pointerEvents]).toEqual(['20px', '19px', '48px', 'none']);
        });
    } finally {
        document.body.classList.remove('web-android');
    }
});

test('keeps the loading spinner centered on the icon with an uneven touch area', async () => {
    const { button } = renderIconButton({ size: 'small', touchArea: { top: 9, left: 10 }, loading: true });
    await withTouchScreen(() => {
        const area = button.getBoundingClientRect();
        const spinner = button.querySelector('.st-button-spinner')!.getBoundingClientRect();
        // The icon is 20 px, 10 px from the left and 9 px from the top of the touch area
        expect([spinner.left + spinner.width / 2 - area.left, spinner.top + spinner.height / 2 - area.top]).toEqual([20, 19]);
    });
});

test('without availableAt the button is the root element', () => {
    const button = ref<InstanceType<typeof STButton> | null>(null);
    const { container } = render({
        render: () => h('div', [h(STButton, { ref: button, class: 'from-parent' }, () => 'Opslaan')]),
    });
    const element = container.querySelector('button')!;

    expect(element.parentElement!.classList.contains('progress-outline')).toBe(false);
    // Parents focus the button and style it through the root element of the component
    expect(button.value!.$el).toBe(element);
    expect(element.classList.contains('from-parent')).toBe(true);
});

test('availableAt disables the button until that time, with an outline that fills up', async () => {
    const onClick = vi.fn();
    const { container } = render(STButton, {
        props: { variant: 'destructive', availableAt: Date.now() + 300, onClick },
        attrs: { 'data-testid': 'remove' },
        slots: { default: 'Verwijderen' },
    });
    const button = container.querySelector('button')!;

    expect(container.firstElementChild?.classList.contains('progress-outline')).toBe(true);
    expect(button.dataset.testid).toBe('remove');
    expect(button.disabled).toBe(true);
    expect(container.querySelector('.progress-outline-svg')).not.toBeNull();
    button.click();
    expect(onClick).not.toHaveBeenCalled();

    await expect.poll(() => button.disabled).toBe(false);
    await expect.poll(() => container.querySelector('.progress-outline-svg')).toBeNull();
    button.click();
    expect(onClick).toHaveBeenCalledOnce();
});

test('a disabled button stays disabled after availableAt', async () => {
    const { container } = render(STButton, { props: { availableAt: Date.now() + 150, disabled: true }, slots: { default: 'Verwijderen' } });

    await expect.poll(() => container.querySelector('.progress-outline-svg')).toBeNull();
    expect(container.querySelector('button')!.disabled).toBe(true);
});

test('a link has no href before availableAt', async () => {
    const { container } = render(STButton, { props: { href: 'https://www.stamhoofd.be', availableAt: Date.now() + 200 }, slots: { default: 'Website' } });
    const link = container.querySelector('a')!;

    expect(link.hasAttribute('href')).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    await expect.poll(() => link.getAttribute('href')).toBe('https://www.stamhoofd.be');
});

test('a wait below 100 ms disables the button without an outline', async () => {
    const onClick = vi.fn();
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    onTestFinished(() => now.mockRestore());
    const { container } = render(STButton, { props: { availableAt: 10080, onClick }, slots: { default: 'Verwijderen' } });
    const button = container.querySelector('button')!;

    expect(container.querySelector('.progress-outline')).toBeNull();
    expect(button.disabled).toBe(true);
    button.click();
    expect(onClick).not.toHaveBeenCalled();

    now.mockReturnValue(10080);
    await expect.poll(() => button.disabled).toBe(false);
    expect(container.querySelector('.progress-outline')).toBeNull();
});

test('availableAt in the past leaves the button enabled without an outline', () => {
    const { container } = render(STButton, { props: { availableAt: Date.now() - 1000 }, slots: { default: 'Verwijderen' } });

    expect(container.querySelector('button')!.disabled).toBe(false);
    expect(container.querySelector('.progress-outline')).toBeNull();
});

test('a later availableAt disables the button again and restarts the outline', async () => {
    const { container, rerender } = render(STButton, { props: { availableAt: Date.now() + 150 }, slots: { default: 'Verwijderen' } });

    await expect.poll(() => container.querySelector('button')!.disabled).toBe(false);
    await rerender({ availableAt: Date.now() + 5000 });

    expect(container.querySelector('button')!.disabled).toBe(true);
    await expect.poll(() => container.querySelector('.progress-outline-svg')).not.toBeNull();
});

test('buttons with the same availableAt become available together', async () => {
    const availableAt = Date.now() + 300;
    const { container } = render({
        render: () => h('div', [
            h(STButton, { availableAt }, () => 'Verwijderen'),
            h(STButton, { availableAt }, () => 'Alles verwijderen'),
        ]),
    });
    const [first, second] = [...container.querySelectorAll('button')];

    expect(first.disabled && second.disabled).toBe(true);
    await expect.poll(() => first.disabled).toBe(false);
    expect(Date.now()).toBeGreaterThanOrEqual(availableAt);
    await expect.poll(() => second.disabled).toBe(false);
});

test.each(['column', 'row'] as const)('a waiting button fills its outline in a %s of buttons', (direction) => {
    // Without the Transition stub of the test utils, so the outline is positioned as in the apps
    const { container } = render({
        render: () => h('div', { style: `display: flex; flex-direction: ${direction}; width: 300px` }, [
            h(STButton, { variant: 'destructive', availableAt: Date.now() + 5000 }, () => 'Verwijderen'),
            h(STButton, {}, () => 'Annuleren'),
        ]),
    }, { global: { stubs: { transition: false } } });
    const outline = container.querySelector('.progress-outline')!.getBoundingClientRect();
    const button = container.querySelector('button')!.getBoundingClientRect();

    expect(button.width).toBe(outline.width);
    expect(button.height).toBe(outline.height);
    if (direction === 'column') {
        expect(outline.width).toBe(300);
    } else {
        expect(outline.width).toBeLessThan(300);
    }
});
