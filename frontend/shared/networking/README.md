# Frontend networking

Use `@stamhoofd/networking` to send requests to Stamhoofd’s API and renderer from the frontend. It adds the client API version and application headers, retries transport failures, and reports when an update is available or required. Use `@stamhoofd/common-networking` for the underlying request primitives and `SessionContext.authenticatedServer` for requests that need a signed-in user.

## Fetch the public platform before sign-in

In a Stamhoofd app after [frontend service setup](../../../contributing/frontend/services.md), fetch the public platform without creating a session:

```ts
import type { Decoder } from '@stamhoofd/common-encoding';
import { NetworkManager } from '@stamhoofd/networking/NetworkManager';
import { Platform } from '@stamhoofd/structures';

const { data: platform } = await NetworkManager.server.request({
    method: 'GET',
    path: '/platform',
    decoder: Platform as Decoder<Platform>,
});
```

`platform` is a decoded `Platform` with public configuration only. The path leaves out the API version because the middleware sets it on each attempt. Use `NetworkManager.rendererServer` to send a request to the renderer host with the same transport middleware.

See the request guide for [session servers](../../../packages/common/networking/docs/requests.md#sessioncontextserver--sessioncontextauthenticatedserver) and [request owners and cancellation](../../../packages/common/networking/docs/requests.md#aborting-requests-request-owner). Run the transport tests with `stam test networking`.
