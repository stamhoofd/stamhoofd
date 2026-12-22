# Getting started

[Development do’s and don’ts](development-guidelines.md)
[Playwright tests](../tests/playwright/README.md)

## Installation

Please check our [README.md](https://github.com/stamhoofd/stamhoofd)

[Testing on iOS](testing/ios.md)

[Screenshots of seating plans](testing/seating-plan-snapshots.md)

## Stack

- Node.js + TypeScript backend. We use our own routing engine as a replacement for Express.js or something similar. This library is documented in [this](../packages/node/endpoints/docs/endpoints.md) guide
- [Vue.js](https://vuejs.org/) (TS) + [Vite](https://vite.dev/) frontend
- [Capacitor](https://capacitorjs.com/) for the mobile app
- We use a number of custom-built libraries, mostly for frontend work or for sharing code between the frontend and backend. They’re all documented here. It might take a bit to get used to them, but once you do, you’ll see how much easier and more reusable they make our code.

## Encoding & decoding

> One of the most important concepts in our code base. Start here.

[Encoding & decoding (structures)](../packages/common/encoding/README.md#encoding--decoding-structures)

[Writing AutoEncoder classes](../packages/common/encoding/docs/autoencoder.md)

[Patching data](../packages/common/encoding/docs/patching.md)

[Versioning data](../packages/common/encoding/docs/versioning.md)

## Frontend guides

[Views and navigation (Vue App Navigation)](../packages/browser/navigation/docs/getting-started.md)

[Building UI with the design system](frontend/design-system.md)

[Design system and Storybook (@stamhoofd/ui)](../frontend/shared/ui/README.md)

[Device and platform hooks (@stamhoofd/web-environment)](../frontend/shared/web-environment/README.md)

[View building blocks (inline components and classes)](frontend/building-blocks.md)

[View API’s](frontend/view-apis.md)

[Patching inside views](frontend/patching.md)

[Sending (authenticated) requests in the frontend](../packages/common/networking/docs/requests.md)

[Storing data locally in the browser/app](frontend/local-storage.md)

[Frontend service ownership](frontend/services.md)

## Backend guides

[Writing endpoints](../packages/node/endpoints/docs/endpoints.md) and the [middleware lifecycle diagram](../packages/node/endpoints/docs/endpoints.md#middleware-lifecycle)

[Storing data in the database](../packages/node/database/docs/models.md)

## Common patterns

[Encrypting data for security keys (@stamhoofd/encryption)](../shared/encryption/README.md)

[Security keys in the browser (@stamhoofd/frontend-security-keys)](../frontend/shared/security-keys/README.md)

[Observability in Stamhoofd: choosing between logs, traces and metrics](observability.md)

[OpenTelemetry decorators](../packages/common/opentelemetry-decorators/README.md)

[OpenTelemetry terminal renderer](../packages/node/opentelemetry-terminal/README.md)

[Terminal coordination](../packages/node/terminal/README.md)

[OpenTelemetry subprocesses](../packages/node/opentelemetry-process/README.md)

[Development lifecycle adapters](../packages/node/dev-tools/README.md)

[Node observability SDK setup and configuration](../packages/node/observability/README.md)

---

These are guides on how we generally do certain things in the Stamhoofd code base.

[Checkout flows in Stamhoofd](patterns/checkout-flows.md)

## Introductions

---

[Introduction to the webshop checkout flow](patterns/webshop-checkout.md)
