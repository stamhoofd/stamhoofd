# @stamhoofd/web-environment

The device and platform the frontend runs on: the operating system, whether it is the native app, a phone or a
small window. Components read it with hooks instead of global properties, so they can be tested and shown in
Storybook with any environment.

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

The package only depends on Vue (see `stamhoofd.approvedDependencies` in `package.json`).
