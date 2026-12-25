import type { InjectionKey } from 'vue';
import { inject, provide } from 'vue';

type DefinitionListContext = {
    readonly size: 'small' | 'medium' | 'large';
    readonly layout: 'default' | 'stacked' | 'inline';
};

const key: InjectionKey<DefinitionListContext> = Symbol('STDefinitionList');

export function provideDefinitionList(context: DefinitionListContext) {
    provide(key, context);
}

/** The size and layout of the surrounding STDefinitionList. */
export function useDefinitionList(): DefinitionListContext {
    return inject(key, { size: 'medium', layout: 'default' });
}
