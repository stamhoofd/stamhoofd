import CopyableDirective from '#directives/Copyable.ts';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import type { PropType } from 'vue';
import { defineComponent } from 'vue';

test('copies the text of the element after the value became null', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const result = render(defineComponent({
        directives: { copyable: CopyableDirective },
        props: { value: { type: String as PropType<string | null>, default: null } },
        template: '<button v-copyable="value" type="button">Text</button>',
    }), { props: { value: 'first' as string | null } });
    const button = result.getByRole('button');

    await userEvent.click(button);
    expect(writeText).toHaveBeenLastCalledWith('first');

    await result.rerender({ value: null });
    await userEvent.click(button);
    expect(writeText).toHaveBeenLastCalledWith('Text');
});
