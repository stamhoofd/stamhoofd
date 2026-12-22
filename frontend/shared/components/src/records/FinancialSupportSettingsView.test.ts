import { FinancialSupportSettings } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import Checkbox from '../inputs/Checkbox.vue';
import STInputBox from '../inputs/STInputBox.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import SaveView from '../navigation/SaveView.vue';
import FinancialSupportSettingsView from './FinancialSupportSettingsView.vue';

test.each([
    { inherited: true, title: 'an inherited setting can not be changed' },
    { inherited: false, title: 'a setting that is not inherited can be changed' },
])('$title', ({ inherited }) => {
    const result = render(FinancialSupportSettingsView, {
        props: {
            financialSupport: FinancialSupportSettings.create({}),
            inheritedFinancialSupport: FinancialSupportSettings.create({ preventSelfAssignment: inherited }),
            saveHandler: vi.fn().mockResolvedValue(undefined),
        },
        global: {
            provide: { reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn(), reactive_navigation_present: vi.fn() },
            components: { Checkbox, SaveView, STErrorsDefault, STInputBox, STList, STListItem },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });
    const checkbox = result.container.querySelector<HTMLInputElement>('input[type=checkbox]')!;

    expect(checkbox.checked).toBe(inherited);
    expect(checkbox.disabled).toBe(inherited);
});
