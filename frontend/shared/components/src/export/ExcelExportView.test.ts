import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { SelectableColumn } from '@stamhoofd/frontend-excel-export/SelectableColumn';
import { SelectableSheet } from '@stamhoofd/frontend-excel-export/SelectableSheet';
import { SelectableWorkbook } from '@stamhoofd/frontend-excel-export/SelectableWorkbook';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import Checkbox from '../inputs/Checkbox.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import ExcelExportView from './ExcelExportView.vue';

test('the button that starts the export is named after what it does', async () => {
    await page.viewport(1000, 700);
    const workbook = new SelectableWorkbook({
        sheets: [
            new SelectableSheet({
                id: 'members',
                name: 'Leden',
                columns: [new SelectableColumn({ id: 'name', name: 'Naam' })],
            }),
        ],
    });

    render(TestAppWithModalStackComponent, {
        props: {
            // A test renders the view right away, without loading it asynchronously
            // eslint-disable-next-line stamhoofd/async-component-with-properties
            root: new ComponentWithProperties(ExcelExportView, {
                workbook,
                configurationId: 'test',
                localExporter: () => Promise.resolve(),
            }),
        },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any },
            components: { Checkbox, STList, STListItem },
            directives: { tooltip: {} },
        },
    });

    await expect.element(page.getByTestId('save-button')).toHaveTextContent('Exporteren');
    await expect.element(page.getByTestId('save-button')).not.toHaveTextContent('Opslaan');
    expect(document.querySelector('.st-navigation-bar')?.textContent).toContain('Exporteren naar Excel');
});
