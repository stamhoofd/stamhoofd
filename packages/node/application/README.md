# Running a Node application

An `Application` is a name and a `start` function. Export the application without starting it. The launcher chooses how to run it.

```ts
import { createServer } from 'node:http';
import type { Application } from '@stamhoofd/node-application';

export default {
    name: 'example',
    async start(lifecycle) {
        const server = createServer((_req, res) => res.end('OK'));
        server.once('close', () => void lifecycle.close());
        server.listen(3000);
        await lifecycle.ready(server);
    },
} satisfies Application;
```

`ready(server)` waits until the server is listening. A worker can call `ready()` without a server. Call `close()` after graceful cleanup. If startup throws, the runner records the failure, flushes telemetry and rethrows.
