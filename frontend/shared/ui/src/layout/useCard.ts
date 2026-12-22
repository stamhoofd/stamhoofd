import type { InjectionKey, Ref } from 'vue';
import { inject, provide } from 'vue';

type CardContext = {
    /** The element that holds the default slot of the card. */
    body: Readonly<Ref<HTMLElement | null>>;
};

const key: InjectionKey<CardContext> = Symbol('STCard');

export function provideCard(context: CardContext) {
    provide(key, context);
}

/** The surrounding STCard, or null outside a card. */
export function useCard(): CardContext | null {
    return inject(key, null);
}
