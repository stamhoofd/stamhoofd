import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { File, Image, Resolution, Sponsor } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import EditSponsorView from './EditSponsorView.vue';

function createImage() {
    const file = new File({ id: 'file', server: 'https://cdn.example.com', path: 'photo.png', size: 100 });
    return Image.create({ source: file, resolutions: [new Resolution({ file, width: 100, height: 100 })] });
}

test('removing the banner keeps the logo', async () => {
    const saveHandler = vi.fn();
    const sponsor = Sponsor.create({ name: 'Bakkerij', logo: createImage(), banner: createImage() });
    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const root = new ComponentWithProperties(EditSponsorView, { sponsor, isNew: true, saveHandler });
    render(ModalStackComponent, {
        props: { root },
        global: {
            config: { globalProperties: { $t: (key: string) => $t(key), $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { tooltip: {} },
        },
    });

    await page.getByRole('button', { name: 'Verwijderen' }).last().click();
    await page.getByTestId('save-button').click();

    await vi.waitFor(() => expect(saveHandler).toHaveBeenCalled());
    const saved = sponsor.patch(saveHandler.mock.calls[0][0]);
    expect(saved.banner).toBeNull();
    expect(saved.logo?.id).toBe(sponsor.logo!.id);
});
