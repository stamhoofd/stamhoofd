import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STViewActionButton from './STViewActionButton.vue';
import type { ViewAction } from './viewAction.ts';

function renderAction(action: ViewAction, props: { placement?: 'navigation-bar' | 'toolbar'; disabled?: boolean; loading?: boolean } = {}) {
    const screen = render(STViewActionButton, { props: { placement: 'navigation-bar', action, ...props } });
    return screen.container.querySelector('button')!;
}

test('saving is a checkmark with an accessible name on phones', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const button = renderAction({ type: 'save' });
    expect([...button.classList]).toEqual(expect.arrayContaining(['icon', 'success', 'highlight']));
    expect(button.getAttribute('aria-label')).toBeTruthy();
    expect(button.textContent).toBe('');
    expect(button.type).toBe('submit');
});

test('another action shows its text on phones', () => {
    setTestDevice({ platform: 'android', phone: true });
    const button = renderAction({ type: 'action', text: 'Aanrekenen' });
    expect(button.textContent).toBe('Aanrekenen');
    expect(button.classList).toContain('pill');
    expect(button.classList).not.toContain('icon');
});

test.each(['iOS', 'android', 'web'] as const)('an action shows its icon before its text on %s', (platform) => {
    setTestDevice({ platform, phone: platform !== 'web', width: 400 });
    const button = renderAction({ type: 'action', text: 'Exporteren', icon: 'download' });
    expect([...button.children].map(child => child.classList.contains('download') ? 'icon' : child.textContent)).toEqual(['icon', 'Exporteren']);
});

test.each([['iOS', 48, '24px'], ['android', 56, '16px']] as const)('a large button has the size of a floating button on %s', (platform, height, radius) => {
    setTestDevice({ platform, phone: true });
    const screen = render(STViewActionButton, { props: { placement: 'navigation-bar', action: { type: 'action', text: 'Beoordelen' }, size: 'large' } });
    const button = screen.container.querySelector('button')!;
    expect(button.offsetHeight).toBe(height);
    expect(getComputedStyle(button).borderRadius).toBe(radius);
});

test('a destructive action is destructive on every platform', () => {
    const action: ViewAction = { type: 'destructive', text: 'Verwijderen' };
    expect(renderAction(action).classList).toContain('destructive');
    expect(renderAction(action, { placement: 'toolbar' }).classList).toContain('destructive');
    setTestDevice({ platform: 'iOS', phone: true });
    expect(renderAction(action).classList).toContain('destructive');
});

test('the next step has an arrow after its text, and its own text when it has one', () => {
    const button = renderAction({ type: 'next', text: 'Doorgaan naar betalen', count: 3 }, { placement: 'toolbar' });
    expect([...button.children].map(child => child.className.includes('arrow-right') ? 'arrow' : child.textContent)).toEqual(['Doorgaan naar betalen', 'arrow', '3']);
});

test.each(['iOS', 'web'] as const)('submits its form on %s, but not while loading', async (platform) => {
    setTestDevice({ platform, phone: platform === 'iOS' });
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    const loading = ref(true);
    const screen = render(() => h('form', { onSubmit }, h(STViewActionButton, { placement: 'navigation-bar', action: { type: 'save' }, loading: loading.value })));
    const button = screen.container.querySelector('button')!;
    button.click();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(button.getAttribute('aria-busy')).toBe('true');

    loading.value = false;
    await nextTick();
    button.click();
    expect(onSubmit).toHaveBeenCalledOnce();
});

// Animation frames are the clock of the delay
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => {
    vi.useRealTimers();
});

test('a delay keeps the button disabled, with an outline of the time left', async () => {
    const button = renderAction({ type: 'confirm', text: 'Verwijderen', destructive: true, delay: 2000 }, { placement: 'toolbar' });
    expect(button.disabled).toBe(true);
    expect(document.querySelector('.progress-outline-svg')).not.toBeNull();
    vi.advanceTimersByTime(2100);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
});
