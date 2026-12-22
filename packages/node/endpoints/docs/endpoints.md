# Writing endpoints

Endpoints in Stamhoofd are stored in `backend/app/<app name>/src/endpoints`

## Middleware lifecycle

Register middleware on the server when wiring up an app. Request middleware runs around dispatch; response middleware can change the **intended reply** before encoding. If an object implements both interfaces, pass it to both registration methods.

```ts
routerServer.addRequestMiddleware(LogMiddleware);
routerServer.addResponseMiddleware({
    handleResponse(_request, response) {
        response.headers['Cache-Control'] = 'no-store';
    },
});
```

The normal path for a matched endpoint is:

```mermaid
flowchart TD
    subgraph incoming["HTTP only: receive request"]
        writer["Node creates IncomingMessage and ServerResponse"] --> start["onHttpRequestStart(incoming, responseWriter)"]
        start --> parse["Parse Stamhoofd Request"]
    end
    subgraph dispatch["Dispatch inside wrapRun(run, request)"]
        request["handleRequest(request)"] --> match["Match endpoint and decode request"]
        match --> decoded["handleDecodedRequest(decodedRequest, endpoint)"]
        decoded --> handler["endpoint.handle returns the intended Response"]
        handler --> response["handleResponse(request, response)"] --> encode["Encode reply"]
    end
    subgraph outgoing["HTTP only: send reply"]
        write["Write headers and body to ServerResponse"] --> done["Observe finish or premature close"]
    end
    parse --> request
    encode --> write
```

Hooks of the same kind run in registration order, except `wrapRun`: the last wrapper registered is the outermost. Use `wrapRun` for request-scoped async context. Returning from `run()` means encoding has completed, not that the reply has been written. `RouterServer` writes the reply and handles a thrown error afterwards in the same async context, so the context of a `wrapRun` middleware covers the request from after parsing until the reply is written. An error still passes through the wrappers first, so a wrapper can inspect it.

`handleRouteMatch(request, endpointName)` runs as soon as an endpoint is chosen, before its query and body are decoded.

Use `handleResponse` to set a header or change the reply. If encoding or writing fails, `RouterServer` can call it again with an error response and the thrown error. To record the **actual outcome** once, subscribe to the Node writer in `onHttpRequestStart`, before dispatch; [LogMiddleware](../../../../backend/shared/middleware/README.md) does this.

`TestServer` starts with a Stamhoofd `Request` and invokes the dispatch hooks in memory. Use a real `RouterServer` to test HTTP start, final status, streaming or disconnects.

For context that also needs to cover parsing, set `routerServer.wrapHttpRequest`. There is one such wrapper per server; prefer `wrapRun` where the parsed request is enough. The wrapper must invoke `handle()`. It can pass a callback `(endpointName)` to `handle` to receive a matched endpoint's class name before the query and body decoders run. Without a match, the callback is not called.

When observing completion, `matchedEndpointName(responseWriter)` reads the same class name from the Node response, including with no wrapper installed. It returns `undefined` if no endpoint matched.

---

## Inputs

An endpoint has three input options:

- Request body

```typescript
{
		id: 123,
		name: "Pablo"
}
```

- Request query parameters<br>`/members?query=Pablo`
- Request URL parameters <br>`/members/@id`

And responds with an encodable object, a string, a stream or no data at all (undefined).

---

## Usage

#### Requests with query params

- Set the Query type.
- Set a queryDecoder (should implement Decoder)
- You can read the (typed) query data using request.query

> The endpoints do contain some boilerplate code in the `doesMatch` method, in the future we’ll probably want to simplify that.

```typescript
// Params: we don't have them: so set it's type to an empty object
type Params = Record<string, never>;

// Define the type of your query parameters (you can use an Encodeable object)
type Query = LimitedFilteredRequest;

// Define the type of your body
type Body = undefined;

// Define the type of your response
type ResponseBody = Member;

export class GetMembersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    // When specifying a query, you'll need to set the queryDecoder here:
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/members', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
		    const member = Member.create({...});
        return new Response(
            member,
        );
    }
}
```

#### Requests with body

- Set the Body type.
- Set a bodyDecoder
- You can read the (typed) body using request.body

```typescript
// Params: we don't have them: so set it's type to an empty object
type Params = Record<string, never>;

// Define the type of your query parameters (you can use an Encodeable object)
type Query = undefined;

// Define the type of your body
type Body = Member;

// Define the type of your response
type ResponseBody = Member;

export class PutMemberEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    // When specifying a body, you'll need to set the bodyDecoder here:
    bodyDecoder = Member as Decoder<Member>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PUT') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/members', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
		    // Use the request body with request.body (of type Member)
		    const member = Member.create({...});
        return new Response(
            member,
        );
    }
}
```

#### Requests with URL params

> Only string and number parameters are supported

- Set the Params type.
- Correctly set the 2nd argument of parseParameters
- You can read the (typed) parameters using request.params

```typescript
type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = UserWithMembers;

export class GetUserEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/user/@id', { id: String });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        const user = await User.getByID(request.params.id);
        if (!user || !(await Context.auth.canAccessUser(user))) {
            throw Context.auth.error();
        }

        return new Response(await AuthenticatedStructures.userWithMembers(user));
    }
}
```

---

## Throwing errors

When something goes wrong, always throw a SimpleError or SimpleErrors. All other errors will be treated as an internal server error and won’t be visible for the client.

```typescript
async handle(request: DecodedRequest<Params, Query, Body>) {
    if (notok) {
		    throw new SimpleError({
				    code: "invalid_thing",
				    message: "Please make it valid",
					  human: $t('Maak het leesbaar'),

					  // Optionally pass a field
					  // field: 'id',

					  // Optionally pass a custom status code
					  // statusCode: 404
		    })
    }

    // ...
}
```

---

## Translations

Simply use the `$t` global method. Stamhoofd will automatically read the user’s language from the HTTP headers and return the text in the right language.

[Translations](https://github.com/stamhoofd/stamhoofd/blob/main/contributing/frontend/translations.md)

---

## Authentication

All requests are executed in a context. From anywhere in your code, you can use the Context to get data about the current request, but also the currently authenticated user.

**Required authentication**

```typescript
async handle(request: DecodedRequest<Params, Query, Body>) {
		const {token, user} = await Context.authenticate();

		// Garanteed the user is logged in
    // ...
}
```

**Optional authentication**

Sometimes, you don’t require an user to be logged in. E.g. when you do some custom logic if the user is logged in, but it isn’t a hard requirement.

```typescript
async handle(request: DecodedRequest<Params, Query, Body>) {
		const {user} = await Context.optionalAuthenticate();

		if (user) {
				// The user is valid and logged in
				// Do something
		}
}
```

**Getting the current user**

Anywhere in your code you can get the currently logged in user, without having to pass `user` manually.

```typescript
const user = Context.user;
```

**Permission checking**

All access checking methods are implemented in `backend/app/api/src/helpers/AdminPermissionChecker.ts` - you can access them via Context.auth, which also guarantees the current request is authenticated (otherwise it’ll throw an error).

```typescript
if (await Context.auth.canAccessMember(member)) {
    // Do something
}
```
