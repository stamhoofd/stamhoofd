import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import { Option, OptionMenu, TranslatedString } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import EditOptionView from './EditOptionView.vue';

function renderNewOption() {
    const option = Option.create({});
    const saveHandler = vi.fn();

    render(EditOptionView, {
        props: {
            optionMenu: OptionMenu.create({ name: TranslatedString.create('Saus'), options: [Option.create({ name: TranslatedString.create('Ketchup') }), option] }),
            option,
            isNew: true,
            saveHandler,
        },
        global: {
            components: { STErrorsDefault, STInputBox },
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
                longPress: {},
            },
        },
    });

    return { option, saveHandler };
}

const nameInput = () => document.querySelector('.st-input-box input[type="text"]') as HTMLInputElement;
const saveButton = () => document.querySelector('[data-testid="save-button"]') as HTMLButtonElement;

test('a new option without a name is not saved and shows the error at the name field', async () => {
    const { saveHandler } = renderNewOption();

    await userEvent.click(saveButton());

    await vi.waitFor(() => expect(nameInput().closest('.st-input-box')?.textContent).toContain($t('%11M')));
    expect(saveHandler).not.toHaveBeenCalled();
});

test('a new option with a name is saved', async () => {
    const { option, saveHandler } = renderNewOption();

    await userEvent.fill(nameInput(), 'Mayonaise');
    await userEvent.click(saveButton());

    await vi.waitFor(() => expect(saveHandler).toHaveBeenCalledTimes(1));
    const saved = OptionMenu.create({ options: [option] }).patch(saveHandler.mock.calls[0][0]);
    expect(saved.options[0].name.toString()).toBe('Mayonaise');
});
