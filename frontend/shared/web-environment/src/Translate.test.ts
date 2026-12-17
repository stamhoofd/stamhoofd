import { describe, expect, test } from 'vitest';
import { createApp, defineComponent, h } from 'vue';
import type { TranslateFunction } from './Translate.ts';
import { installTranslate, useTranslate } from './Translate.ts';

function translateIn(setupApp: (app: ReturnType<typeof createApp>) => void, key: string) {
    let result = '';
    const app = createApp(defineComponent({
        setup() {
            const $t = useTranslate();
            result = $t(key, { name: 'Welpen' });
            return () => h('div');
        },
    }));
    setupApp(app);
    app.mount(document.createElement('div'));
    app.unmount();
    return result;
}

const translate: TranslateFunction = (key, replace) => `${key}:${String(replace?.name)}`;

describe('useTranslate', () => {
    test('uses the installed translate function', () => {
        expect(translateIn(app => installTranslate(app, translate), '%KC')).toBe('%KC:Welpen');
    });

    test('falls back to the $t global property', () => {
        expect(translateIn((app) => {
            app.config.globalProperties.$t = translate;
        }, '%Vz')).toBe('%Vz:Welpen');
    });
});
