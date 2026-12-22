import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, Platform } from '@stamhoofd/structures';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import XLSX from 'xlsx';
import ImportMembersView from './ImportMembersView.vue';

const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

function renderView() {
    const context = new SessionContext(Organization.create({}), Platform.create({}));

    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const root = new ComponentWithProperties(ImportMembersView, {});
    return render({ render: () => h(ModalStackComponent, { root }) }, {
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), $isStamhoofd: false } as any },
            components: { STErrorsDefault, STNavigationBar, SaveView },
            directives: { tooltip: {} },
            provide: { $context: context, $organizationManager: new OrganizationManager(context) },
        },
    });
}

function chooseFile(container: Element, content: BlobPart, name: string) {
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], name));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
}

describe('ImportMembersView', () => {
    const owner = {};
    let messages: CenteredMessage[] = [];

    beforeEach(() => {
        messages = [];
        CenteredMessage.addListener(owner, message => messages.push(message));
    });

    afterEach(() => {
        CenteredMessage.removeListener(owner);
    });

    test('tells that a file that is not a spreadsheet could not be read', async () => {
        const { container } = renderView();

        chooseFile(container, pngHeader, 'leden.xlsx');

        await expect.poll(() => messages.map(m => m.title)).toEqual([$t('%1A2')]);
    });

    test('tells that a file with only column names has no members', async () => {
        const { container } = renderView();

        chooseFile(container, 'Voornaam;Achternaam\n', 'leden.csv');

        await expect.poll(() => messages.map(m => m.title)).toEqual([$t('We vonden geen leden in dit werkblad')]);
    });

    test('does not count the row with column names', async () => {
        const { container } = renderView();

        chooseFile(container, 'Voornaam;Achternaam\nLid;Een\nLid;Twee\n', 'leden.csv');

        await expect.element(page.getByText($t('{rows}, {columns}', { rows: `2 ${$t('rijen')}`, columns: `2 ${$t('%19v')}` }))).toBeVisible();
        expect(messages).toEqual([]);
    });

    test('counts the columns of a sheet that does not start in the first column', async () => {
        const { container } = renderView();

        const workbook = XLSX.utils.book_new();
        const sheet = XLSX.utils.sheet_add_aoa(XLSX.utils.aoa_to_sheet([]), [['Voornaam', 'Achternaam'], ['Lid', 'Een']], { origin: 'B2' });
        sheet['!ref'] = 'B2:C3';
        XLSX.utils.book_append_sheet(workbook, sheet, 'Leden');
        chooseFile(container, XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }), 'leden.xlsx');

        await expect.element(page.getByText($t('{rows}, {columns}', { rows: $t('%tN', { singular: $t('rij') }), columns: `2 ${$t('%19v')}` }))).toBeVisible();
    });

    test('forgets the previous file when the next one cannot be read', async () => {
        const { container } = renderView();

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Voornaam', 'Achternaam'], ['Lid', 'Een']]), 'Leden');
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Voornaam'], ['Lid']]), 'Oud');
        chooseFile(container, XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }), 'leden.xlsx');
        await expect.element(page.getByText('leden.xlsx')).toBeVisible();
        await expect.element(page.getByRole('option', { name: 'Oud' })).toBeInTheDocument();

        chooseFile(container, pngHeader, 'foto.xlsx');

        await expect.poll(() => messages.map(m => m.title)).toEqual([$t('%1A2')]);
        expect(page.getByText('leden.xlsx').query()).toBeNull();
        expect(container.querySelector('select')).toBeNull();
        expect(container.querySelector('table')).toBeNull();
    });
});
