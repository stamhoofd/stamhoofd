# Navigation API’s

> Make sure to read [Concept of navigation (when to show, present, pop or dismiss)](navigation-concepts.md) before continuing here. Otherwise you’ll have issues with understanding the differences.

These API’s don’t support URL based routing. They are sometimes used in Stamhoofd, but often you better use the [Routes](routes.md) API’s.

### show: Showing a view

```html
<template>
    <div class="st-view">
        <STNavigationBar :title="$t(`Other view`)" />

        <main>
            <h1>{{ $t(`Other view`) }}</h1>

            <p>Hello world</p>

            <button class="button text" type="button" @click="gotoView">Go to other view</button>
        </main>
    </div>
</template>

<script lang="ts" setup>
    import MyView from './my-view.vue';
    import { useShow } from '@stamhoofd/browser-navigation';

    const show = useShow();

    async function gotoView() {
        await show({
            components: [new ComponentWithProperties(MyView, {})],
        });
    }
</script>
```

### **present: Presenting a view**

When presenting view, you need to choose a modalDisplayStyle. This can be “popup”, “sheet” or “bottom-sheet”. A sheet is a smaller version of a popup with a dynamic height (e.g. used in the webshop).

```typescript
const present = usePresent();

async function gotoView() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: new ComponentWithProperties(MyView, {}),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}
```

_In the example above, we wrap MyView with NavigationController (**[NavigationController](controllers.md#navigationcontroller)**) - this wraps MyView in a navigation stack so it can ‘show’ other views. These views will be displayed in the same popup._

#### Bottom sheet

`modalDisplayStyle: 'bottom-sheet'` shows the view in a sheet at the bottom of a phone screen (800px wide or less) that the user can swipe away. On wider screens it is a normal sheet. The sheet is as high as its view and animates height changes when the view shows another view. It closes on a downward swipe, a tap next to it, Escape and the back button of the browser, and asks `shouldNavigateAway` first. While the view asks (for example with a confirmation dialog) the sheet stays open, or comes back up after a swipe; it closes with an animation once the view allows it, and stays open when the view refuses. A swipe that ends moving up never closes. Like a sheet on iOS, a swipe that first scrolled the content to its top never closes the sheet: the sheet bounces with resistance and springs back. The same goes for a swipe on the content that starts within 0.4 seconds after the content last scrolled (also with momentum after the finger lifted) or the sheet bounced, so scrolling up with repeated swipes does not close it. The next swipe with the content at its top moves the sheet directly. With a mouse or pen, the user drags the sheet by its handle (the surface exposes it as `handle`).

This package has no styling for it: the app provides the surface once, with `app.provide('navigation_bottomSheetSurface', STBottomSheet)` (the Stamhoofd apps do this in `VueGlobalHelper.setup`). Without it, a bottom sheet is shown as a sheet. The drag logic is `BottomSheetGesture`; `BottomSheet.vue` measures when a touch starts and, while a finger drags, only writes the transform of the sheet and the opacity of the backdrop, once per animation frame, without rendering the surface again (the surface exposes them as `surface` and `backdrop`). The spring back after a release, opening and closing run as Web Animations of the same properties, sampled from the spring of `BottomSheetGesture` (`animationPath`), so the browser runs them off the main thread at the rate of the display. A finger that catches the sheet stops the animation where the sheet is drawn. Height changes of the views (a push, a pop, or content that loads) also run as a Web Animation, of the `translate` of the surface: the sheet provides a `NavigationSizeAnimator` (`NavigationSizeAnimator.ts`) to the navigation controller directly inside it, which then no longer animates its height with a CSS transition, which would lay out the page in every frame. A taller view gets its height at once and the sheet slides up from where its top was; for a shorter view the sheet slides down and gets the new height when it arrives. A navigation that interrupts it continues from where the sheet is drawn. Navigation controllers inside the views of the sheet keep the CSS transition.

Bottom sheets on top of each other look like a stack: at most two covered sheets stick out above the top one, each a bit narrower and darker, whatever their heights are. There is one backdrop and one large shadow, so the page does not get darker with every sheet. `ModalStackComponent` gives sheets that lie directly on top of each other the same `BottomSheetStack` (`BottomSheetStack.ts`), which knows how each of them is drawn. A sheet above a popup starts a new stack, with its own backdrop. The stack moves the covered sheets along while a sheet opens, closes, is dragged or changes height. The surface exposes the elements for this: `stack`, `shade`, `shadow` and `stackInset` (see `BottomSheetSurface.ts`).

The sheet does not move when the virtual keyboard opens: it runs on below the keyboard, and the keyboard is a bottom safe area for its content. `BottomSheet.vue` follows `visualViewport` (height and `offsetTop`) and, where the keyboard lies over the page (`navigator.virtualKeyboard.overlaysContent`: the native app on Android, and Chromium on tablets with Windows or ChromeOS), the height of the keyboard. It handles these events once per animation frame and passes the screen height and the covered parts to the surface as `viewport` (`getKeyboardViewport`). Chrome on Android also shrinks the visual viewport by its autofill bar above a keyboard that lies over the page, so the sheet adds both. The apps set their `--keyboard-height` with the same function (`@stamhoofd/browser-navigation/KeyboardViewport.js`, used by `ViewportHelper`). The surface moves down as far as iOS scrolls the page up (`offsetTop`), so it stays in place on the screen, and gives its content the covered part as `--keyboard-height` (or the `--keyboard-height` the app sets: the native apps only report the keyboard there). Views pad it at the end of what they scroll, like `--st-safe-area-bottom`, so the content can scroll everything above the keyboard. The sheet scrolls its content so the focused field stays above the keyboard. `tests/playwright/src/tests/bottom-sheet.phone.spec.ts` tests dragging in WebKit and Chromium; headless browsers have no virtual keyboard, so its keyboard tests replace `visualViewport`. How the keyboard of a real iPhone or Android phone behaves still needs a check on a device.

In browsers on Android, `ViewportHelper` adds `interactive-widget=resizes-content` to the viewport meta tag. The browser then makes the page shorter when the keyboard opens, so nothing has to be padded: the sheet only follows the new bottom of the page. Do not use it on iOS: Safari 27.3 and later support it, but give the room back long after the keyboard closed, so the toolbar can not follow the keyboard. Do not set `overlaysContent` in a browser on Android: Chrome 152 to 159 leave the navigation bar of Android out of the keyboard height they report.

### **dismiss/pop: Going back**

- useDismiss(): to undo a ‘present’
- usePop(): to undo a ‘show’

For example, say you ‘present’ a view A, then show view B. If you pop in view B, you’ll go back to view A. If you dismiss in view B, you’ll dismiss both view A and B at the same time (because they are in the same modal stack).

```html
<template>
    <div>
        <button @click="onBackButtonClicked" type="button">Back</button>
    </div>
</template>

<script lang="ts" setup>
    const pop = usePop();

    async function onBackButtonClicked() {
        await pop();
    }
</script>
```

```typescript
const dismiss = useDismiss();

async function onCloseButtonClicked() {
    await dismiss();
}
```

### **shouldNavigateAway: Prevent going back / leaving view**

You can prevent that a view gets popped or is being dismissed. Just implement the shouldNavigateAway method, [and expose it in your view](https://vuejs.org/api/sfc-script-setup#defineexpose).

If you return true, you’ll allow the view from being unmounted/dismissed/popped.

> This won’t prevent showing or presenting views on top of your current view (you can still return to the view, your changes won’t be lost)

```html
<script lang="ts" setup>
    const shouldNavigateAway = async () => {
        if (!hasChanges.value) {
            return true;
        }
        return await CenteredMessage.confirm({
            title: $t('Ben je zeker?'),
            confirmText: $t('Ja, zeker'),
        });
    };

    defineExpose({
        shouldNavigateAway,
    });
</script>
```

When using dismiss or pop, you can set the `force` property to ignore shouldNavigateAway. You can use when you automatically close a view when you clicked the save button and saved all the information in the view.

```typescript
const dismiss = useDismiss();

async function save() {
    // (...) save to the server
    await dismiss({ force: true });
}
```

### **canDismiss / canPop**

By default, the navigationbar will show back and close buttons using these properties. These return true/false depending whether there is a previous view or whether the view was displayed modally.

```html
<template>
    <div>
        <button v-if="canPop" @click="pop" type="button">Terug</button>
        <button v-if="canDismiss" @click="dismiss" type="button">X</button>
    </div>
</template>

<script lang="ts" setup>
    const canDismiss = useCanDismiss();
    const canPop = useCanPop();

    const pop = usePop();
    const dismiss = useDismiss();
</script>
```

---

## Advanced

#### Replacing views

When showing it is possible to simply override your current view with a new view. You’ll still get an animation as normal, but as soon as your view is fully covered, it will be unmounted. There will be no back button to your original view.

> Note that when you replace views, the `shouldNavigateAway` method will be called as if you pop or dismiss a component. You can prevent this by setting `force: true`.

```html
<template> ... </template>

<script lang="ts" setup>
    import MyView from './my-view.vue';
    import { useShow } from '@stamhoofd/browser-navigation';

    const show = useShow();

    async function gotoView() {
        await show({
            components: [new ComponentWithProperties(MyView, {})],
            replace: 1, // Replace 1 view on the stack
        });
    }
</script>
```

_If you want to replace all views in the navigation controller, use a very high number such as 100._

#### Showing multiple views

You can show multiple views in one go. The animation (in animated) will only show the animation to the last view in your array. But when you go back, you’ll first go to the earlier views in your array.

```html
<template> ... </template>

<script lang="ts" setup>
    import MyView from './my-view.vue';
    import { useShow } from '@stamhoofd/browser-navigation';

    const show = useShow();

    async function gotoView() {
        await show({
            components: [
                new ComponentWithProperties(CartView, {}),
                new ComponentWithProperties(CustomerView, {}),
            ],
        });
    }
</script>
```

_If you want to replace all views in the navigation controller, use a very high number such as 100._

#### Disabling animations

By default, Stamhoofd will always use the appropriate animations. In rare situations you can force disable animations.

```html
<template> ... </template>

<script lang="ts" setup>
    import MyView from './my-view.vue';
    import { useShow } from '@stamhoofd/browser-navigation';

    const show = useShow();

    async function gotoView() {
        await show({
            components: [new ComponentWithProperties(MyView, {})],
            animated: false,
        });
    }
</script>
```

---

## Do’s and don’ts

#### Await calls to show, present, navigate, pop and dismiss

These methods are async, and certainly when you chain navigation actions, it is important that you await them.

```typescript
// 🚫 Don't
show({ ... });
present({ ... });
navigate(Route.Test, { ... });
dismiss();
pop();

// ✅ Do
await show({ ... });
await present({ ... });
await navigate(Route.Test, { ... });
await dismiss();
await pop();
```
