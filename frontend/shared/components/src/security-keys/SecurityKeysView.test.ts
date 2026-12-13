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

test('asks the keys of the level of the session and explains there are none yet', async () => {
    const { screen, request } = renderView([]);

    await expect.element(screen.getByTestId('no-security-keys')).toBeVisible();
    await expect.element(screen.getByTestId('security-key-item')).not.toBeInTheDocument();

    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/encryption-keys' });
});

test('lists every key with its name, its type and when it was added', async () => {
    const createdAt = new Date(2026, 5, 1, 10, 30);
    const { screen } = renderView([
        EncryptionKey.create({ id: 'a', name: 'YubiKey van de voorzitter', type: EncryptionKeyType.HardwareKey, createdAt }),
        EncryptionKey.create({ id: 'b', name: 'iCloud-sleutelhanger', type: EncryptionKeyType.Passkey, createdAt }),
    ]);

    const items = screen.getByTestId('security-key-item');
    await expect.poll(() => items.elements()).toHaveLength(2);
    await expect.element(screen.getByTestId('no-security-keys')).not.toBeInTheDocument();

    const hardwareKey = items.nth(0);
    await expect.element(hardwareKey).toHaveTextContent('YubiKey van de voorzitter');
    await expect.element(hardwareKey).toHaveTextContent(Formatter.dateTime(createdAt));
    await expect.element(hardwareKey.getByTestId('security-key-type')).toHaveTextContent('Hardwaresleutel');
    await expect.element(hardwareKey).toHaveAttribute('data-type', EncryptionKeyType.HardwareKey);

    const passkey = items.nth(1);
    await expect.element(passkey).toHaveTextContent('iCloud-sleutelhanger');
    await expect.element(passkey.getByTestId('security-key-type')).toHaveTextContent('Passkey');
    await expect.element(passkey).toHaveAttribute('data-type', EncryptionKeyType.Passkey);

    // The icon also tells the two types apart
    expect(hardwareKey.element().querySelector('.icon.security-key')).not.toBeNull();
    expect(hardwareKey.element().querySelector('.icon.key')).toBeNull();
    expect(passkey.element().querySelector('.icon.key')).not.toBeNull();
    expect(passkey.element().querySelector('.icon.security-key')).toBeNull();
});

test('shows why the keys could not be loaded', async () => {
    const { screen } = renderView(new SimpleError({ code: 'permission_denied', message: 'No access', human: 'Je hebt geen toegang.' }));

    await expect.element(screen.getByText('Je hebt geen toegang.')).toBeVisible();
    await expect.element(screen.getByTestId('security-keys-view')).not.toBeInTheDocument();
});
