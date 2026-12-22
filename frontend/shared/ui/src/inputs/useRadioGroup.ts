import type { InjectionKey } from 'vue';
import { inject, provide } from 'vue';

type RadioGroupContext = {
    /** The name of the radios in the group that have none of their own. */
    name: string;
};

const key: InjectionKey<RadioGroupContext> = Symbol('STRadioGroup');

export function provideRadioGroup(context: RadioGroupContext) {
    provide(key, context);
}

/** The surrounding STRadioGroup, or null outside a group. */
export function useRadioGroup(): RadioGroupContext | null {
    return inject(key, null);
}
