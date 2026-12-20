import type { InjectionKey, Ref } from 'vue';
import { inject, provide } from 'vue';

export type ThumbnailSize = 'small' | 'medium' | 'large';

type ThumbnailStackContext = {
    size: Readonly<Ref<ThumbnailSize | undefined>>;
};

const key: InjectionKey<ThumbnailStackContext> = Symbol('STThumbnailStack');

export function provideThumbnailStack(context: ThumbnailStackContext) {
    provide(key, context);
}

/** The surrounding STThumbnailStack, or null outside a stack. */
export function useThumbnailStack(): ThumbnailStackContext | null {
    return inject(key, null);
}
