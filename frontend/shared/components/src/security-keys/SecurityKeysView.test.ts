import { SimpleError } from '@stamhoofd/common-errors';
import { EncryptionKey, EncryptionKeyType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import SecurityKeysView from './SecurityKeysView.vue';

function renderView(keys: EncryptionKey[] | Error) {
    const request = vi.fn().mockImplementation(() => keys instanceof Error ? Promise.reject(keys) : Promise.resolve({ data: keys }));

    const screen = render(SecurityKeysView, {
        global: {
            // Registered globally in the apps, and used like that by the loading view
            components: { STErrorsDefault, STNavigationBar },
            provide: {
                $context: { authenticatedServer: { request } },
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                } as any,
            },
        },
    });

    return { screen, request };
}

function items() {
    return [...document.querySelectorAll<HTMLElement>('[data-testid="security-key-item"]')];
}

test('asks the keys of the level of the session and explains there are none yet', async () => {
    const { screen, request } = renderView([]);

    await expect.element(screen.getByTestId('no-security-keys')).toBeVisible();
    expect(items()).toHaveLength(0);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/encryption-keys' });
});

test('lists every key with its name, when it was added and an icon for its type', async () => {
    const createdAt = new Date(2026, 5, 1, 10, 30);
    const { screen } = renderView([
        EncryptionKey.create({ id: 'a', name: 'YubiKey van de voorzitter', type: EncryptionKeyType.HardwareKey, createdAt }),
        EncryptionKey.create({ id: 'b', name: 'iCloud-sleutelhanger', type: EncryptionKeyType.Passkey, createdAt }),
    ]);

    await expect.element(screen.getByText('YubiKey van de voorzitter')).toBeVisible();
    expect(document.querySelector('[data-testid="no-security-keys"]')).toBeNull();

    const [hardwareKey, passkey] = items();
    expect(items()).toHaveLength(2);

    expect(hardwareKey.textContent).toContain('YubiKey van de voorzitter');
    expect(hardwareKey.textContent).toContain(Formatter.dateTime(createdAt));
    expect(hardwareKey.querySelector('.icon.security-key')).not.toBeNull();
    expect(hardwareKey.querySelector('.icon.key')).toBeNull();

    expect(passkey.textContent).toContain('iCloud-sleutelhanger');
    expect(passkey.querySelector('.icon.key')).not.toBeNull();
    expect(passkey.querySelector('.icon.security-key')).toBeNull();
});

test('shows why the keys could not be loaded', async () => {
    const { screen } = renderView(new SimpleError({ code: 'permission_denied', message: 'No access', human: 'Je hebt geen toegang.' }));

    await expect.element(screen.getByText('Je hebt geen toegang.')).toBeVisible();
    expect(document.querySelector('[data-testid="security-keys-view"]')).toBeNull();
});
