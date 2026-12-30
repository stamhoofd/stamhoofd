import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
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
    ['primary', 'large', 'button st-button primary'],
    ['secondary', 'large', 'button st-button secundary'],
    ['destructive', 'large', 'button st-button destructive'],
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
        h(STButton, { variant: 'outline', size: 'medium', icon: 'add' }, () => 'Filter'),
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

test.each([['small', 28], ['medium', 36], ['large', 40]] as const)('a %s outline button with only an icon is a square of %s px, with the icon in the middle', (size, side) => {
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    const screen = render(STButton, { props: { variant: 'outline', size, icon: 'trash', label: 'Verwijderen' } });
    const button = screen.getByRole('button', { name: 'Verwijderen' }).element();
    const box = button.getBoundingClientRect();
    const icon = button.querySelector('.icon')!.getBoundingClientRect();

    expect([box.width, box.height]).toEqual([side, side]);
    expect(icon.x - box.x).toBeCloseTo(box.right - icon.right, 0);
    expect(icon.y - box.y).toBeCloseTo(box.bottom - icon.bottom, 0);
});

test('the icon can have the color of a status', () => {
    const screen = render(STButton, { props: { variant: 'outline', icon: 'clock', iconVariant: 'success' }, slots: { default: () => 'Verwerkt' } });

    expect(screen.container.querySelector('.icon')!.getAttribute('data-variant')).toBe('success');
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

test.each(['primary', 'secondary', 'destructive'] as const)('renders a %s button 28, 36 or 40 px high, with a smaller icon in the small and medium size', async (variant) => {
    for (const [size, height, iconSize] of [['small', 28, 16], ['medium', 36, 20], ['large', 40, undefined]] as const) {
        const { container, unmount } = render(STButton, { props: { variant, size, icon: 'external' }, slots: { default: () => 'Oplossen' } });

        expect(container.querySelector('.st-button')!.getBoundingClientRect().height, size).toBe(height);
        if (iconSize) {
            expect(container.querySelector('.icon')!.getBoundingClientRect().width, size).toBe(iconSize);
        }
        await unmount();
    }
});

test('is large by default', () => {
    const { container } = render(STButton, { props: { variant: 'primary' }, slots: { default: () => 'Opslaan' } });

    expect(container.querySelector('.st-button')!.getBoundingClientRect().height).toBe(40);
});

test('a tiny icon button fits a line of small text', () => {
    const { container } = render(() => ['Uitbetaling', h(STButton, { variant: 'icon', size: 'tiny', icon: 'info-circle', label: 'Meer info', href: '#docs', target: '_blank' })]
        .map((_, index, content) => h('p', { style: 'font-size: 13px; line-height: 20px; margin: 0' }, content.slice(0, index + 1))));
    const [text, withButton] = [...container.querySelectorAll('p')].map(p => p.getBoundingClientRect().height);

    expect(withButton).toBe(text);
    expect(container.querySelector('a')!.target).toBe('_blank');
});

test('the photo variant looks the same in both themes, with a touch area of 44 px', () => {
    const { container } = render(STButton, { props: { variant: 'photo' }, slots: { default: () => 'Herstel' } });
    const button = container.querySelector('button')!;

    expect(getComputedStyle(button).color).toBe('rgb(255, 214, 10)');
    expect(button.getBoundingClientRect().height).toBe(32);
    expect(getComputedStyle(button, '::after').inset).toBe('-6px');
});

test('the plain variant keeps the style of its content', () => {
    const { container } = render(() => h('h2', { style: 'font-size: 21px; font-weight: 700; color: rgb(1, 2, 3)' }, [h(STButton, { variant: 'plain' }, () => 'Tickets')]));
    const style = getComputedStyle(container.querySelector('button')!);

    expect([style.fontSize, style.fontWeight, style.color, style.backgroundColor]).toEqual(['21px', '700', 'rgb(1, 2, 3)', 'rgba(0, 0, 0, 0)']);
});
