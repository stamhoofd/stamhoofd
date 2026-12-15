# Stamhoofd frontend

## Caddy setup

To automate SSL certificate for a wide range of domains, caddy is used instead of nginx. In production, nginx is still used for the API since a wildcard certificate is required.

In development, Caddy is managed by the repository CLI. Run `pnpm stam setup` to configure local DNS and certificate trust, then `pnpm stam services up` to start the shared services.

## Development

Run `pnpm stam dev frontend` from the repository root to start the frontend applications. Dashboard and registration are source packages compiled through `app/web-app`, not standalone applications.

### Exception reporting

When a catch consumes an unexpected exception and continues with a fallback, use
`void reportException({ error, boundary: 'browser.<area>.<operation>', logger })`
from `@stamhoofd/common-errors` with the original error, a fixed boundary and
your package's module-level `logs.getLogger('@stamhoofd/<package>')` from
`@opentelemetry/api`. Keep expected cancellation, retry and
validation paths local. An exception that reaches Vue, the window, or `useErrors().handle`
already has a reporting path.

For detached UI promises, `.catch(reportCaughtException('browser.<area>.<operation>'))`
from `@stamhoofd/components/errors/reportCaughtException` preserves the local log
and filters expected request and import failures.

Production delivery uses the [configured browser origin](../packages/common/errors/README.md).

### Linking shared dependencies

We use shared dependencies between front and back end. In order to debug changes in multiple repositories, you need to use `yalc`. Use `pnpm run build && yalc publish --push` in one of the dependencies and use `yalc link @stamhoofd/stamhoofd-structures` once (for example, change the name of the dependency). Restart development servers after linking or unlinking. After the dependencies are deployed and have new version numbers, you'll need to upgrade the dependencies without yalc.

### Development environment

Recommended development environment is VS Code. It should automatically ask you to install the recommended extensions. These are defined in `.vscode/extensions.json`. You'll get a popup from VS Code to install these.

### Linting and formatting

Please install the ESLint and Vetur extension. Prettier is optional, but recommended (disabled for Javascript, TypeScript and Vue files). ESLint is used as a formatter for JavaScript, TypeScript and Vue files. Prettier and ESLint do not work well together, so make sure you disable Prettier for these file types (these settings are already configured in the VSCode workspace settings).

If you do not install the ESLint extension, you won't see linting errors during development. This will make it harder and annoying to develop changes because you'll get lots of warnings and errors when you try to run the code.

### Configuration with webpack

Webpack is used for bundling all the files.

### Single file components (Vue.js)

Single file components are used. These group the HTML, TypeScript/JavaScript and SCSS related to the same Vue component in a single file. [Check the official documentation](https://vuejs.org/v2/guide/single-file-components.html).

- `app/dashboard/src/**/*.vue`: Components used by the dashboard app (stamhoofd.app)
- `app/registration/src/**/*.vue`: Components used by the registration app
- `shared/components/src/**/*.vue`: Components used by both the registration app and the dashboard app

### Styling with SCSS

You can add styles on multiple places, but be careful where:

- `shared/scss/`
    - Variables
    - Styling used in multiple components
    - Reused styles that have dedicated components
- `shared/components/`
    - Styles of a shared component, not used outside the component
- `app/{dashboard or registration}/components/`
    - Styles of a local component, not used outside the component
    - Global styles specific to the app
    - Local margins and paddings (try to keep too specific margin and paddings out of shared styles)
- `app/{dashboard or registration}/src/App.vue`
    - Inserting the shared styles from the shared scss folders
    - Global styles specific to the service

[SASS modules (@use)](https://sass-lang.com/documentation/at-rules/use) are used over imports, since imports will get removed from SASS in the future.

Inside vue.config.js, we specified to always include `@use "~scss/base/variables.scss" as *;` in webpack SCSS assets (in components). This makes it easier to use variables (to be discussed).

The PostCSS [autoprefixer plugin](https://github.com/postcss/autoprefixer) is enabled by default via Vue CLI. [More information about CSS configuration in Vue CLI](https://cli.vuejs.org/guide/css.html).

### TypeScript

[TypeScript](https://www.typescriptlang.org/) is used over JavaScript.

### Designs

Designs are made in Figma and some in Sketch (still need to pick a final one). You can request access via [@SimonBackx](https://github.com/SimonBackx).

## Structure (outdated)

```bash
# Styling and variables that is used by multiple services
scss/
    base/
        # Adds extra fonts
        fonts.scss
        # Reset all browser specific styles that we don't want to use
        reset.scss
        # Styling for text (use with @extend .style-name)
        text-styles.scss
        # Color and other variable definitions
        variables.scss
    # Style one or multiple elements that are reused often (buttons, inputs)
    components/
    # Styling single elements
    elements/
    # Define the layout of elements without defining the style of the elements
    layout/

 # Fonts, images, icons used by multiple services
assets/
src/
    # One folder per (micro)frontend.
    {service-name}/
        # Compiled result of pnpm run build is stored in this folder
        dist/
        # Modules
        node_modules/
        # These files will be public, but other public files are added by webpack
        # Normally, you will not have to add files here
        public/
            # Index file, modified by webpack during compilation to include the compiled sources in /src
            index.html
        src/
            # Images, fonts, and other assets only used by this service.
            assets/
            # Contains all the service specific vue components, optionally grouped in folders
            components/
            # Root vue component that is mounted to the #app element by main.ts
            App.vue
            # The root file that mounts the App component to the DOM
            main.ts
            # Add syntax support in your IDE to write JSX-style typescript code (not used)
            shims-tsx.d.ts
            # Makes sure your IDE understands .vue files
            shims-vue.d.ts
        # Defines the browsers we support, e.g. used for css prefixes
        .browserlistrc
        # ESLint config
        .eslintrc.js
        # Package manifest
        package.json
        # Vue cli configuration file (best to adjust webpack config here)
        vue.config.js
    # All shared scripts and assets
    shared/
        # Vue components used by multiple services, optionally grouped in folders
        components/
        classes/

    tsconfig.json
```
