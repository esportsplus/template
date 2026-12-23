# @esportsplus/template

High-performance, compiler-optimized HTML templating library for JavaScript/TypeScript. Templates are transformed at build time into optimized DOM manipulation code with zero runtime parsing overhead.

## Features

- **Compile-time transformation** - Templates converted to optimized code during build
- **Zero runtime parsing** - No template parsing at runtime
- **Reactive integration** - Works with `@esportsplus/reactivity` for dynamic updates; changes reach the DOM at the end of the task that made them (reactivity's microtask pass, which also applies each task's array changes to array slots in one batch), and `flush()` from `@esportsplus/reactivity` applies them synchronously. Array slots have no `flush()` of their own; an array slot's `length` is the array's, ahead of the rendered rows only until that pass
- **Event delegation** - Efficient event handling with automatic delegation
- **Lifecycle events** - `onconnect`, `ondisconnect`, `onfirstpaint`, `ontick`
- **Async slots** - Async functions run as async computeds in `EffectSlot`: fallback content while pending, re-runs on their signals, latest result wins
- **Non-destructive reordering** - Uses `moveBefore` DOM API for array sort/reverse when available
- **HMR support** - Fine-grained hot module replacement for templates in development
- **Type-safe** - Full TypeScript support

## Installation

```bash
pnpm add @esportsplus/template
```

## Transformer Plugins

The library requires a build-time transformer to convert template literals into optimized code. Choose the plugin for your build tool:

### Vite

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import template from '@esportsplus/template/compiler/vite';

export default defineConfig({
    plugins: [template()]
});
```

HMR is automatically enabled in development mode (`vite dev`). When a file containing `html` templates is saved, only the affected template factories are invalidated and re-created — no full page reload needed.

### TypeScript Compiler (tsc)

For direct `tsc` compilation, use the transformer:

```typescript
// tsconfig.json (with ts-patch or ttypescript)
{
    "compilerOptions": {
        "plugins": [
            { "transform": "@esportsplus/template/compiler/tsc" }
        ]
    }
}
```

## Basic Usage

```typescript
import { html, render } from '@esportsplus/template';

// Static template
const greeting = html`<div class="greeting">Hello World</div>`;

// Dynamic text
const message = (text: string) => html`<div>${text}</div>`;

// Dynamic attributes
const button = (cls: string) => html`<button class="${cls}">Click</button>`;

// Render to DOM: render() takes a factory and builds the content inside its own root
render(document.body, () => greeting);
```

## Template Syntax

### Text Slots

```typescript
// Basic text interpolation
const text = (value: string) => html`<span>${value}</span>`;

// Multiple slots
const multi = (a: string, b: string) => html`<p>${a} and ${b}</p>`;

// Adjacent slots
const adjacent = (a: string, b: string, c: string) => html`<div>${a}${b}${c}</div>`;
```

### Attribute Slots

```typescript
// Class
const dynamic = (cls: string) => html`<div class="${cls}"></div>`;

// Mixed static and dynamic
const mixed = (dynamic: string) => html`<div class="base ${dynamic}"></div>`;

// Multiple attributes
const attrs = (id: string, cls: string, style: string) =>
    html`<div id="${id}" class="${cls}" style="${style}"></div>`;

// Data attributes
const data = (value: string) => html`<div data-value="${value}"></div>`;
```

Each whitespace-separated class interpolation keeps its own binding, including effects:

```typescript
const control = (type: 'checkbox' | 'radio' | 'switch', state: { active: boolean }) =>
    html`<div class="${type === 'radio' ? 'checkbox checkbox--radio' : type} ${() => state.active && '--active'}"></div>`;
```

Safe constants are folded into the template HTML. Immutable string/number literal-union parameters can select precompiled static variants (up to 16 combinations); unknown or mutable values retain runtime bindings. Callbacks are never evaluated during compilation. Effects also work inside composed values such as `class="item-${() => state.id}"` and `style="width: ${() => state.width}px"`. Literal whitespace in quoted attributes is preserved.

### Spread Attributes

```typescript
// Spread object as attributes
const spread = (attrs: Attributes) => html`<div ${attrs}></div>`;

// With static attributes
const spreadMixed = (attrs: Attributes) =>
    html`<div class="base" ${attrs}></div>`;

// Inline objects are typed: DOM properties accept a value or an effect
const field = (state: { name: string; locked: boolean }) =>
    html`<input ${{
        disabled: () => state.locked,
        oninput: (e) => (state.name = (e.target as HTMLInputElement).value),
        value: () => state.name
    }}>`;
```

### Nested Templates

```typescript
// Map to nested templates
const list = (items: string[]) =>
    html`<ul>${items.map(item => html`<li>${item}</li>`)}</ul>`;

// Deeply nested
const nested = (sections: { title: string; items: string[] }[]) =>
    html`<div>
        ${sections.map(section => html`
            <section>
                <h2>${section.title}</h2>
                <ul>${section.items.map(item => html`<li>${item}</li>`)}</ul>
            </section>
        `)}
    </div>`;
```

### Conditional Rendering

```typescript
// Conditional class
const toggle = (active: boolean) =>
    html`<div class="${active ? 'active' : 'inactive'}"></div>`;

// Conditional content
const conditional = (show: boolean, content: string) =>
    html`<div>${show ? content : ''}</div>`;

// Conditional template
const conditionalTemplate = (items: string[] | null) =>
    html`<div>
        ${items ? html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>` : html`<p>No items</p>`}
    </div>`;
```

## Reactive Bindings

### Effect Slots

Function expressions automatically become reactive effect slots:

```typescript
import { html } from '@esportsplus/template';

// Arrow function = reactive
const counter = (state: { count: number }) =>
    html`<div>${() => state.count}</div>`;

// Reactive class
const toggle = (state: { active: boolean }) =>
    html`<div class="${() => state.active ? 'on' : 'off'}"></div>`;

// Reactive style
const progress = (state: { width: number }) =>
    html`<div style="${() => `width: ${state.width}px`}"></div>`;

// A class array and a style object, each diffed whole into one write
const panel = (state: { active: boolean, depth?: number }) =>
    html`<div ${{
        class: () => ['panel', state.active && '--active'],
        style: () => ({ '--depth': state.depth, opacity: 0 })
    }}></div>`;
```

A class or style binding may return an array, which is merged entry by entry: falsy entries drop out. A style
value may also be an object of declarations by property name; a `null`, `undefined`, `false` or empty value leaves its
declaration out, so the object can keep one shape while declarations come and go. Numbers, `0` included, are written as
they are.

Functions passed at runtime are reactive too, including inside arrays: a component's content such as
`[header, () => state.body]` renders the function as its own effect slot, as does an array returned from an effect.

### Array Slots

For reactive arrays, use `html.reactive`:

```typescript
import { html } from '@esportsplus/template';

const todoList = (todos: string[]) =>
    html`<ul>${html.reactive(todos, todo => html`<li>${todo}</li>`)}</ul>`;
```

Array sort and reverse operations use the `moveBefore` DOM API when available, preserving element state (focus, animations, iframe content) during reordering. Falls back to `insertBefore` in older browsers.

### Virtual Slots

For long lists, `html.virtual` renders only the rows near the viewport. Rows may have
any height, heights may change after render, and the array is reactive: push, splice,
sort, and the rest update the list in place without moving what the reader is looking at.

```typescript
import { html } from '@esportsplus/template';

const feed = (posts: Post[]) =>
    html`<div class="feed">${html.virtual(posts, post => html`<article>${post.body}</article>`)}</div>`;
```

The scroller is the nearest ancestor with `overflow-y: auto` or `scroll`, or the window.
The one option is `anchor`. The default `'start'` is a feed: the list opens at the top and
appends never move the viewport. Rows added above hold the rows being read still, and a reader
at the top stays there and sees them arrive. `'end'` is a chat: the list opens at the last row, follows
appends while the reader is at the end, releases as soon as the reader scrolls up, and
re-engages when they return to the end.

```typescript
html`<div class="thread">${html.virtual(messages, message => html`<p>${message.text}</p>`, { anchor: 'end' })}</div>`
``` Row heights are measured with `ResizeObserver` after layout
and before paint, cached on the row element, and used to keep the scrollbar and the
scroll position stable when rows above the viewport change size. Reactive array
mutations work the same way as with `html.reactive`.

Rows must not carry vertical margins, since `ResizeObserver` reports the border box;
use padding on the row or `gap` on the container. The slot sets `overflow-anchor: none`
on the scroller. Inside a `tbody` the spacers are `tr` elements.

The runtime class is `VirtualSlot`; its instance exposes reactive `length` and `range`,
`scrollTo(index, align)` with `start`, `center`, or `end`, and `dispose()`.

### Async Slots

An async function in an effect slot runs as an async computed. While it is pending the slot shows what `fallback()` was
given, if anything, then the result. It re-runs when a signal it read before its first `await` changes, and only the
latest run's result is shown, so a slow earlier response never overwrites a newer one. A rejection is reported through
`reportError` (with the `@esportsplus/template:` prefix) and the slot keeps what it showed. Content the function builds
before its first `await`, such as its fallback, belongs to that run: it is released when the function re-runs or the slot
is released.

```typescript
import { html } from '@esportsplus/template';

// Async with fallback content while loading
const asyncContent = () =>
    html`<div>${async (fallback: (content: any) => void) => {
        fallback(html`<span>Loading...</span>`);
        const data = await fetchData();
        return html`<span>${data}</span>`;
    }}</div>`;

// Simple async (no fallback): empty until it settles
const simpleAsync = () =>
    html`<div>${async () => {
        const data = await fetchData();
        return html`<span>${data}</span>`;
    }}</div>`;

// Re-fetches whenever `id` changes; a response for an older id is dropped
const user = (id: Signal<number>) =>
    html`<div>${async () => {
        const current = read(id);
        return html`<span>${(await fetchUser(current)).name}</span>`;
    }}</div>`;
```

## Events

### Standard DOM Events

Events use delegation by default for efficiency: one native listener on the document per event, which runs the
binding of the nearest bound element the event passed through.

`touchmove`, `touchstart`, and `wheel` listeners are passive, so their handlers cannot call `preventDefault()`: they are
the only events whose listeners can hold up scrolling. Bind through [`onconnect`'s `on`](#binding-through-onconnect)
with `passive: false` when one must cancel.

Every listener is called with the element as `this`, the event, and a disposer that removes the binding for good, for
conditions `once` can't express:

```typescript
html`<form onsubmit=${function (this: HTMLFormElement, e: SubmitEvent, dispose: VoidFunction) {
    if (valid(this)) {
        dispose();
    }
}}></form>`;
```

```typescript
// Click
const button = (handler: () => void) =>
    html`<button onclick="${handler}">Click</button>`;

// Keyboard
const input = (handler: (e: KeyboardEvent) => void) =>
    html`<input onkeydown="${handler}">`;

// Input
const textbox = (handler: (e: Event) => void) =>
    html`<input oninput="${handler}">`;

// Multiple events
const interactive = (click: () => void, hover: () => void) =>
    html`<div onclick="${click}" onmouseenter="${hover}">Interact</div>`;
```

### Document and Window Events

Use `ondocument{event}` or `onwindow{event}` for a host-wide listener owned by a
template element:

```typescript
const shortcut = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'k') {
        event.preventDefault();
        openSearch();
    }
};

html`<button ondocumentkeydown=${shortcut}>Search</button>`;
html`<button ${{ ondocumentkeydown: shortcut }}>Search</button>`;
html`<div onwindowresize=${() => layout()}></div>`;
```

Host events fire regardless of whether the event originated inside the owning
element. Registration happens when the template binds the element, and template
disposal removes it automatically. An owner out of the document is skipped, and
one removed by native DOM calls is released (see [Removing Template Content](#removing-template-content)).
Multiple owners each receive the event in registration order; register
shared shortcuts once. Handlers receive the owning element as `this`; use
`event.currentTarget` for the document or window.
Replacing an event binding on the same owner removes the previous registration.

### Once Events

Prefix any event with `once` to remove the binding before its first invocation:

```typescript
html`<button onceclick=${start}>Start</button>`;
html`<dialog oncedocumentkeydown=${dismiss}></dialog>`;
html`<div oncewindowload=${ready}></div>`;
```

### Binding Through `onconnect`

Anything an event key can't express (capture, direct attachment, a cancelable passive event, another target, early
disposal) binds through `onconnect`. Its listener receives the element and [`on()`](#ontarget-event-listener-options),
wrapped so every binding it makes belongs to the element:

```typescript
html`<div onconnect=${(element, on) => {
    on(document, 'keydown', key, { capture: true });
    on(element, 'pointerdown', press, { direct: true });
    on(element, 'wheel', wheel, { direct: true, passive: false });
    on(element.closest('form')!, 'reset', reset);
}}></div>`;
```

- **When it runs:** once, untracked, the first time the element is connected, so ancestors can be looked up inside
  it and reading signals doesn't run it again.
- **Lifetime:** every binding made through its `on` is removed when the element is disposed (a move doesn't dispose
  it). While the element is out of the document none of them run, on any target; an element removed by native DOM
  calls is released as [document and window handlers are](#removing-template-content). Each call also returns its own
  disposer and accepts `signal`, for listeners that should stop earlier.
- **Cleanup:** a function the listener returns runs once, when the element is released. Return nothing when there is
  nothing to stop.
- **Composition:** the `onconnect` of each separate attribute object runs; they stack in order. Pass helpers'
  attribute objects separately or as an array rather than merging them with object spread.
- There is no `on` attribute: an `on` key in a template or attribute object fails the build (or throws at runtime)
  and is a type error.

### on(target, event, listener, options?)

Binds `listener` to any `EventTarget` (an element, `document`, `window`, a `MediaQueryList`, a node that has left the
DOM) and returns a disposer that removes this binding:

```typescript
import { on } from '@esportsplus/template';

type EventOptions = {
    capture?: boolean;      // listen in the capture phase; implies direct on an element
    direct?: boolean;       // attach to the element instead of delegating
    once?: boolean;
    passive?: boolean;      // default: true for touchmove, touchstart and wheel, false otherwise
    signal?: AbortSignal;   // aborting it removes this binding
};

// One controller per gesture ends every listener it started
let gesture = new AbortController(),
    signal = gesture.signal;

on(document, 'touchmove', scroll, { passive: false, signal });
on(e.target!, 'touchmove', scroll, { direct: true, passive: false, signal });  // keeps working once the node is detached

// Page-lifetime singleton
on(matchMedia('(prefers-color-scheme: dark)'), 'change', recolor);
```

- **Listener:** called with the target as `this`, the event, and a disposer. Overloads on the target's type give the
  event names and event types (`Document`, `Window`, `MediaQueryList`, `HTMLElement`, `Element`, then any
  `EventTarget` with any event name and `Event`).
- **Delegation** is used only for an element target with an event that isn't
  [attached directly](#direct-attach-events), and neither `direct` nor `capture` set; everything else attaches to the
  target. A delegated binding only runs while its element is in the document and isn't shadowed by a nearer bound
  element, so a node that may be detached while listened to needs `direct: true`.
- **Shared, lazy native listeners:** one per target, event, capture and passive, added by the first binding that
  needs it and removed with the last. Calls add up: each is its own binding with its own disposer. Event keys keep
  their rule of one per element and event.
- **Ending a binding:** the returned disposer, the listener's `dispose` argument, `once`, or `signal` aborting,
  whichever comes first. A `signal` already aborted binds nothing; the binding removes its `abort` listener however
  it ends. To combine signals, use `AbortSignal.any([a, b])`.
- **Lifetime:** outside `onconnect`'s `on` nothing ties a binding to an element; the template never removes it. Where
  it needs one, pass a `signal` and abort it in the element's or component's `ondisconnect`.

### Lifecycle Events

Custom lifecycle events for DOM attachment:

```typescript
// Called when element is added to DOM, with an on() bound to it (see Binding Through onconnect); a function it returns
// runs when the element is released
const connect = (handler: (el: HTMLElement, on: On) => VoidFunction | void) =>
    html`<div onconnect="${handler}">Connected</div>`;

// Called when the content that owns the element is released (see Removing Template Content)
const disconnect = (handler: (el: HTMLElement) => void) =>
    html`<div ondisconnect="${handler}">Will disconnect</div>`;

// Called once, the frame after the element's first paint
const firstpaint = (handler: (el: HTMLElement) => void) =>
    html`<div onfirstpaint="${handler}">Painted</div>`;

// Called on animation frame (with dispose function)
const tick = (handler: (dispose: () => void, el: HTMLElement) => void) =>
    html`<div ontick="${handler}">Animating</div>`;
```

### Ownership and Cleanup

Every binding a template makes (listeners, host events, reactive attributes, lifecycle hooks, nested slots) belongs
to the reactivity owner building it: the `render()` root, an array row, an effect slot's current run, or an HMR
instance. Disposing an owner releases everything nested in it, then its nodes are removed; nothing walks the removed
DOM. Cleanups run in registration order, and compiled templates register descendants first, so a child's cleanups
run before its parent's.

An effect slot's content is built inside the effect, so it belongs to the run that built it: the next run releases it.
A run that returns the same node or array slot as the last one leaves it in place, and a text update rewrites the text
node; neither releases anything the slot does not own. Content the slot shows but did not build (a node built by the
surrounding template) keeps its bindings until its own owner is disposed.

Content built while a reactivity owner runs (a template slot, a `root()` or `effect()` of your own, an `onconnect`
or `onfirstpaint` listener) registers on that owner. Content built with no owner at all (an `html` template called at
module scope, in an event handler, or after an `await`) has nowhere to register, so its cleanups wait on its nodes
until a template insertion that contains them adopts them: `render()` into its root, a static slot into its owner, an
effect or async slot into the content it shows, released when that content is replaced.

The rule: content lives under `render()` or another owner, or whoever built it disposes it. In development, cleanups
still unadopted at the next idle sweep are released by the sweep (see
[Removing Template Content](#removing-template-content)) once their node has been in the document and left it, so
`ondisconnect` on an element with no owner fires there only. Production builds never sweep.

### Removing Template Content

**Never remove or replace template-owned nodes by hand**: no `el.remove()`, `replaceWith`, `replaceChildren`,
`removeChild`, `innerHTML`/`outerHTML`/`textContent`/`innerText` writes or `insertAdjacentHTML` on content a template
rendered. Change what is rendered instead: return different content from an effect slot, change a reactive array, or
call the disposer `render()` returned. Template removal releases the bindings first, then removes the nodes; nothing
watches the DOM for other removals, so content removed any other way is only partly reclaimed.

Nodes you create yourself (`document.createElement`, a third-party widget's DOM) are yours: appending them to a
template element and removing them again is fine, as long as the template's own nodes stay where it put them.

What is still healed when other code removes template content, without a `MutationObserver`:

- **A whole root, in development.** An idle sweep (`requestIdleCallback`, `setTimeout` fallback; about once a second,
  only while something is tracked) checks the anchors of top-level slots: `render()` roots, HMR instances, slots
  created outside any template, and nodes holding unadopted cleanups. When a host removes the container, the outermost
  slot removed with it is released, along with everything it owns, including effects nothing they read ever changes
  again and content inside shadow roots, and a `@esportsplus/template:` warning names it: in production the sweep does
  not exist, so the same removal leaks. The sweep is in the package's development build only, selected by the
  `development` export condition of `@esportsplus/template/env`, which Vite, webpack, Rollup (with node-resolve) and
  esbuild set for development builds and Vitest sets for tests; tooling without export conditions gets the production
  build.
- **Window and document handlers, and bindings made through `onconnect`'s `on`.** A handler whose element is out of the document is
  never run; if the element had been mounted, the outermost slot removed with it is released at the end of the task.
- **Effects and reactive attributes.** One that reruns on a mounted node now out of the document skips its work and
  is released at the end of the task.
- **Moves.** A node removed and reinserted within the same task is kept, and an effect that skipped a rerun while it
  was out runs again.

What is not healed: an element removed by other code from content whose root is still mounted (a row, a panel inside
a page). Its `ondisconnect` hook, and whatever its `onconnect`/`onfirstpaint` listeners created (observers, timers,
subscriptions), stay alive until the enclosing slot or root is released, unless one of the guards above reaches it
first.

Errors thrown by these cleanups are reported through `reportError` (prefixed `@esportsplus/template:`), not thrown.
Only content once seen in the document is released this way; content built but never inserted is left alone and
stops being watched after about a minute.

**Iframes.** Render within the document the template runs in; an iframe runs its own copy of the template. Content
rendered from this document into an iframe's document still reports `isConnected` after the iframe is removed, so it
is released only by template disposal.

**Templates are factories.** Call a template each time you need its content; do not cache rendered nodes across
effect runs or reinsert detached content. Content kept out of the document past the end of a task, a rerun or a sweep
counts as removed, and content an effect run built is released by the next run, so either comes back with its
bindings released. Static content (no bindings or hooks) is unaffected.

**Compiler warning.** The Vite plugin warns, in `vite` and `vite build` alike, wherever a removal is written directly
on template output: a call to `remove`, `replaceWith`, `replaceChildren`, `removeChild` or `insertAdjacentHTML`, or a
write to `innerHTML`, `outerHTML`, `textContent` or `innerText`, whose target is an `html` result, the element a
lifecycle hook (`onconnect`, `ondisconnect`, `onfirstpaint`, `ontick`) receives, `this` in an event handler written
as a `function`, or a variable initialized from one of those and never reassigned. Only handlers written in the
template itself are followed; anything it cannot trace (a handler passed in by name, a node found by
`querySelector`, nodes you created) is not flagged, so no warning does not mean no violation. Each warning names the
removal as `file:line:column`, and a `vite build` that reuses a module's cached result reports it again, so warm and
cold builds warn alike. The `tsc` plugin does not warn.

### Direct Attach Events

Some events don't bubble and are attached directly:

- `onfocus`, `onblur`, `onfocusin`, `onfocusout`
- `onload`, `onerror`
- `onmouseenter`, `onmouseleave`
- `onplay`, `onpause`, `onended`, `ontimeupdate`
- `onscroll`, `onsubmit`, `onreset`

```typescript
const input = (focus: () => void, blur: () => void) =>
    html`<input onfocus="${focus}" onblur="${blur}">`;
```

## SVG Support

Use `html` for SVG templates — the compiler handles SVG elements natively:

```typescript
import { html } from '@esportsplus/template';

const circle = (fill: string) =>
    html`<svg width="100" height="100">
        <circle cx="50" cy="50" r="40" fill="${fill}"/>
    </svg>`;
```

A sprite icon is a `<use>` of a symbol id; the compiler needs nothing for it, and the `href` may be an in-document `#id` (dev) or an external `/assets/sprite.hash.svg#id` (build):

```typescript
const icon = (href: string) => html`<svg><use href='${href}'/></svg>`;
```

A symbol in an external sprite comes from another document: inherited properties (`color`, custom properties) still flow in from the `<use>`, but the page's selectors cannot style the elements inside the symbol. An icon that needs document CSS inside the symbol must be authored as an inline `html\`<svg>…</svg>\`` template instead of a sprite import.

## API Reference

### Exports

| Export | Description |
|--------|-------------|
| `html` | Template literal tag for HTML and SVG |
| `render` | Mount renderable to DOM element |
| `setClass` | Write an element's whole class list in one call: `[static, ...parts]`, merged with every other writer |
| `setList` | Set class/style list attributes with merge support |
| `setProperty` | Set a single element property/attribute |
| `setProperties` | Set multiple properties from an object |
| `setStyle` | Write an element's whole style list in one call: `[static, ...parts]`, merged with every other writer |
| `on` | Bind a listener to any `EventTarget`; returns its disposer |
| `onconnect` | Lifecycle: element connected to DOM, just before its first paint; gets an `on` owned by the element |
| `ondisconnect` | Lifecycle: element disconnected from DOM |
| `onfirstpaint` | Lifecycle: once, the frame after the element's first paint |
| `ontick` | Lifecycle: RAF animation loop |
| `runtime` | Route event name to correct handler |
| `slot` | Static slot rendering |
| `ArraySlot` | Reactive array rendering |
| `VirtualSlot` | Virtualized reactive array rendering |
| `EffectSlot` | Reactive effect rendering |
| `clone` | Clone a node (uses `importNode` on Firefox) |
| `EMPTY_FRAGMENT` | Shared empty document fragment |
| `marker` | Slot position comment node |
| `template` | Create cached template factory |
| `text` | Create text node |
| `accept` | HMR accept handler (dev only) |
| `createHotTemplate` | HMR template factory (dev only) |

### Types

```typescript
type Renderable<T> = ArraySlot<T> | DocumentFragment | Effect<T> | Node | NodeList | Primitive | Renderable<T>[];
type Effect<T> = (dispose: VoidFunction) => T extends unknown[] ? Renderable<T>[] : Renderable<T>;
type Element<T extends HTMLElement = HTMLElement> = T & Attributes<T>;
type Attribute<T extends HTMLElement = HTMLElement> = Primitive | ((element: T) => Primitive | Primitive[]);
type Style = Record<string, Primitive>;
type StyleAttribute<T extends HTMLElement = HTMLElement> = Primitive | Style | ((element: T) => Primitive | Style | (Primitive | Style)[]);
type Attributes<T extends HTMLElement = HTMLElement> = {
    class?: Attribute<T> | Attribute<T>[];
    style?: StyleAttribute<T> | StyleAttribute<T>[];
    on?: never;
    onconnect?: (element: T, on: typeof import('@esportsplus/template').on) => VoidFunction | void;
    ondisconnect?: (element: T) => void;
    onfirstpaint?: (element: T) => void;
    ontick?: (dispose: VoidFunction, element: T) => void;
} & { [K in keyof GlobalEventHandlersEventMap as `on${K}` | `once${K}`]?: (this: T, event: GlobalEventHandlersEventMap[K], dispose: VoidFunction) => void }
  & { [K in keyof DocumentEventMap as `ondocument${K}` | `oncedocument${K}`]?: (this: T, event: DocumentEventMap[K], dispose: VoidFunction) => void }
  & { [K in keyof WindowEventMap as `onwindow${K}` | `oncewindow${K}`]?: (this: T, event: WindowEventMap[K], dispose: VoidFunction) => void }
  & Record<PropertyKey, unknown>;

type EventOptions = { capture?: boolean; direct?: boolean; once?: boolean; passive?: boolean; signal?: AbortSignal };

interface Factory<A, C, R, P = {}> {
    (): R;
    <T extends A>(attributes: T): R;
    <T extends C>(content: T): R;
    (attributes: A, content?: C): R;
    bind(context: { attributes?: Partial<A>, content?: C }): Factory<A, C, R, P> & P;
}
```

`Attributes` types the keys the runtime treats specially: `class`/`style` lists, lifecycle hooks, and event listeners, whose `event` and `this` are typed per event. Every other key (DOM properties, `aria-*`, `data-*`, SVG attributes, custom attributes) falls through to `Record<PropertyKey, unknown>`, so components can declare their own props with any name. `Attributes<HTMLInputElement>` narrows the element passed to listeners, lifecycle hooks, and attribute effects; parameters are checked bivariantly, so `(el: HTMLInputElement) => ...` is accepted where `HTMLElement` is expected.

Content effects receive a disposer that tears down their slot; attribute effects receive the element they are bound to. `component()` returns a `Factory` intersected with the `properties` it was given, whose `bind` presets a partial set of attributes.

### render(parent, factory) / render(parent, attributes, factory)

Calls the factory once, untracked, inside a root of its own and mounts what it returns into the parent; returns a
disposer. Everything the factory builds is owned by that root, so its slots are nested under it. A factory returning a
function renders that function reactively, as any function slot does. Calling the disposer removes the mounted
content, stops its reactive bindings, and unbinds any attributes `render` set on the parent. Pending frame or async
work from the mounted content is dropped.

```typescript
import { html, render } from '@esportsplus/template';

const App = () => html`<div>App</div>`;
const dispose = render(document.getElementById('root'), () => App());

render(document.body, { class: 'dark' }, () => App());
dispose();
```

## Complete Example

```typescript
import { html, render } from '@esportsplus/template';

type Todo = { id: number; text: string; done: boolean };

const TodoItem = (todo: Todo, onToggle: () => void, onDelete: () => void) => html`
    <li class="${() => todo.done ? 'completed' : ''}">
        <input type="checkbox"
            checked="${() => todo.done}"
            onchange="${onToggle}">
        <span>${todo.text}</span>
        <button onclick="${onDelete}">Delete</button>
    </li>
`;

const TodoApp = (state: {
    todos: Todo[];
    input: string;
    addTodo: () => void;
    toggleTodo: (id: number) => void;
    deleteTodo: (id: number) => void;
    setInput: (value: string) => void;
}) => html`
    <div class="todo-app">
        <h1>Todos</h1>
        <form onsubmit="${(e: Event) => { e.preventDefault(); state.addTodo(); }}">
            <input type="text"
                value="${() => state.input}"
                oninput="${(e: Event) => state.setInput((e.target as HTMLInputElement).value)}"
                placeholder="Add todo...">
            <button type="submit">Add</button>
        </form>
        <ul>
            ${html.reactive(state.todos, todo =>
                TodoItem(
                    todo,
                    () => state.toggleTodo(todo.id),
                    () => state.deleteTodo(todo.id)
                )
            )}
        </ul>
    </div>
`;

// Mount
render(document.body, () => TodoApp(/* state */));
```

## How Transformation Works

The transformer converts template literals into optimized code at build time:

**Input:**
```typescript
const greeting = (name: string) => html`<div class="hello">${name}</div>`;
```

**Output (simplified):**
```typescript
// One root element: the factory clones the element itself
const $template = template('<div class=hello>', true);

const greeting = (name: string) => {
    const root = $template();
    slot(root, name, ANCHOR_SOLE);
    return root;
};
```

A template with exactly one root element evaluates to that `Element`; text alone evaluates to a `Text` node, and
anything else to a `DocumentFragment`. All three render the same through `render()`, slots and `html.reactive`; code
that reaches into a result (`.firstChild` to take the row) must handle the element case.

Key optimizations:
- Template HTML is parsed once and cached
- Slot positions are computed at compile time
- Type analysis determines optimal slot binding
- No runtime template parsing

## Dependencies

- `@esportsplus/reactivity` - Reactive primitives
- `@esportsplus/queue` - Object pooling
- `@esportsplus/typescript` - TypeScript compiler utilities
- `@esportsplus/utilities` - Utility functions

## License

MIT
