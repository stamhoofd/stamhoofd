import type { App, InjectionKey } from 'vue';
import { getCurrentInstance, inject } from 'vue';

export type TranslateFunction = (key: string, replace?: Record<string, string | { toString(): string }>) => string;

const TranslateKey: InjectionKey<TranslateFunction> = Symbol('Translate');

/** Provides the translate function to useTranslate(). The I18n plugin of @stamhoofd/frontend-i18n calls this. */
export function installTranslate(app: App, translate: TranslateFunction) {
    app.provide(TranslateKey, translate);
}

/**
 * Falls back to the $t global property or global function, for tests that only set those.
 * @todo Remove once every app and test installs the translate function.
 */
function getLegacyTranslate(): TranslateFunction {
    const properties = getCurrentInstance()?.appContext.config.globalProperties as { $t?: TranslateFunction } | undefined;
    const global = (globalThis as { $t?: TranslateFunction }).$t;
    return properties?.$t ?? global ?? (key => key);
}

/**
 * Translates a key, e.g. `const $t = useTranslate()` and `$t('%KC')`. Keep the name $t: the translation tooling
 * finds keys by `$t('%aG0')`.
 */
export function useTranslate(): TranslateFunction {
    return inject(TranslateKey, null) ?? getLegacyTranslate();
}
