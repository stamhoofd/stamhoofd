import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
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

test('hides the glyph of an icon button while loading', () => {
    const screen = render(STButton, { props: { variant: 'icon', icon: 'add', label: 'Toevoegen', loading: true } });
    const button = screen.getByRole('button', { name: 'Toevoegen' }).element();

    expect(getComputedStyle(button, '::before').opacity).toBe('0');
    expect(button.querySelector('.spinner-container')).not.toBeNull();
});

test('without a delay the button is the root element', () => {
    const { container } = render(STButton, { slots: { default: 'Opslaan' } });

    expect(container.firstElementChild?.tagName).toBe('BUTTON');
    expect(container.querySelector('.progress-outline')).toBeNull();
});

test('a delay disables the button until the outline is full', async () => {
    const onClick = vi.fn();
    const { container } = render(STButton, {
        props: { variant: 'destructive', delay: 300, onClick },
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

test('a disabled button stays disabled after the delay', async () => {
    const { container } = render(STButton, { props: { delay: 50, disabled: true }, slots: { default: 'Verwijderen' } });

    await expect.poll(() => container.querySelector('.progress-outline-svg')).toBeNull();
    expect(container.querySelector('button')!.disabled).toBe(true);
});

test('a link has no href during the delay', async () => {
    const { container } = render(STButton, { props: { href: 'https://www.stamhoofd.be', delay: 200 }, slots: { default: 'Website' } });
    const link = container.querySelector('a')!;

    expect(link.hasAttribute('href')).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    await expect.poll(() => link.getAttribute('href')).toBe('https://www.stamhoofd.be');
});

test.each(['column', 'row'] as const)('a delayed button fills its outline in a %s of buttons', (direction) => {
    // Without the Transition stub of the test utils, so the outline is positioned as in the apps
    const { container } = render({
        render: () => h('div', { style: `display: flex; flex-direction: ${direction}; width: 300px` }, [
            h(STButton, { variant: 'destructive', delay: 5000 }, () => 'Verwijderen'),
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
