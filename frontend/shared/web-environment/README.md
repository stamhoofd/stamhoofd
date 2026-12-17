# @stamhoofd/web-environment

What the app provides to components: the device and platform the frontend runs on (the operating system, whether it
is the native app, a phone or a small window) and the translate function. Components read them with hooks instead of
global properties, so they can be tested and shown in Storybook with any environment.

```ts
import { useIsAndroid, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';

const isAndroid = useIsAndroid();
```

Apps install the environment once (`VueGlobalHelper.setup` does this):

```ts
installWebEnvironment(app, {
    os: 'iOS',
    isNative: true,
    isPhone: true,
    isMobile: true,
    isTouch: true,
});
```

`installWebEnvironment` also sets the global properties (`$OS`, `$isAndroid`, `$isPhone`...) that older components
still use in their templates. Without an installed environment, the hooks fall back to those global properties, for
tests that only set global properties.

## Translations

```ts
import { useTranslate } from '@stamhoofd/web-environment/Translate';

const $t = useTranslate();
const label = $t('%KC');
```

Keep the name `$t`: the translation tooling finds keys by `$t('...')`. The I18n plugin of `@stamhoofd/frontend-i18n`
installs the translate function (`app.use(i18n)`); tests and Storybook call `installTranslate(app, translate)`. Without
an installed function, `useTranslate()` falls back to the `$t` global property or global function.

The package only depends on Vue (see `stamhoofd.approvedDependencies` in `package.json`).
