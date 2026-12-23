import { computed, dispose, effect, owner, read, root, signal, write } from '@esportsplus/reactivity';
import type { Computed } from '@esportsplus/reactivity';
import { isAsyncFunction } from '@esportsplus/utilities';
import { ANCHOR_MARKER } from '../constants';
import { Element, Renderable, SlotGroup } from '../types';
import { text } from '../utilities'
import { claim, detach, MOUNTED, ondisconnect, own, OWNED, report, run, stale, track } from './cleanup';
import type { Owner, Slot } from './cleanup';
import render from './render';


// oxlint-disable-next-line typescript/no-explicit-any -- public signature: a slot takes a function of any parameters
type Content = (...args: any[]) => any;


function insert(anchor: Element, mode: number, node: Node) {
    if (mode === ANCHOR_MARKER) {
        anchor.after(node);
    }
    else {
        anchor.appendChild(node);
    }
}

function unwrap(value: unknown): unknown {
    if (typeof value === 'function') {
        return unwrap( (value as () => unknown)() );
    }

    if (value == null || value === false) {
        return '';
    }

    return value;
}


// Content built inside the effect belongs to the run that built it, as reactivity owns whatever a run creates, so the
// next run releases it. A run returning the object already shown leaves the DOM alone, so a node built outside the
// effect keeps its bindings. Content no owner built is adopted here and released when it is replaced.
class EffectSlot implements Slot {
    anchor: Element;
    content: VoidFunction[] | null = null;
    disposed = false;
    disposer: VoidFunction | null;
    group: SlotGroup | null = null;
    mode: number;
    state = 0;
    textnode: Node | null = null;
    value: unknown = null;
    within: Owner | null;


    constructor(anchor: Element, fn: Content, mode: number = ANCHOR_MARKER) {
        this.anchor = anchor;
        this.disposer = null;
        this.mode = mode;
        this.within = owner();

        // Owner disposal removes the DOM range wholesale; releasing is all that is left, so late promise work cannot
        // write into detached nodes or create orphan effects
        ondisconnect(anchor, () => this.release());

        if (isAsyncFunction(fn)) {
            // An async computed: it reruns when a signal read before its first await changes, keeps only the latest
            // result, and a rejection surfaces through read(). What fallback() is given shows while it is pending.
            this.disposer = root((dispose) => {
                // The computed below runs the function on creation, before any effect run could own it; content built
                // before its first await belongs to this slot
                own(this);

                let fallback = signal<unknown>(undefined),
                    value = computed(() => (fn as (fallback: (content: Renderable<unknown>) => void) => Promise<Renderable<unknown>>)(
                        (content) => write(fallback, content)
                    )) as Computed<unknown> & { pending: Computed<boolean> };

                effect(() => {
                    if (!this.live()) {
                        return;
                    }

                    let content: unknown;

                    if (read(value.pending)) {
                        content = read(fallback);

                        // Nothing to show until fallback() is called or the function settles
                        if (content === undefined) {
                            return;
                        }
                    }
                    else {
                        try {
                            content = read(value);
                        }
                        catch (e) {
                            report([e], 'async slot');
                            return;
                        }
                    }

                    if (!this.disposed) {
                        this.update(content);
                    }
                });

                return dispose;
            });
        }
        else {
            let disposeSlot = fn.length ? () => this.dispose() : undefined,
                // Reruns already wait for reactivity's microtask, so each one writes straight away.
                node = effect(() => {
                    if (!this.live()) {
                        return;
                    }

                    let value = unwrap( fn(disposeSlot) );

                    if (!this.disposed) {
                        this.update(value);
                    }
                });

            // Disposed during its first run, before the disposer existed
            if (this.disposed) {
                dispose(node);
            }
            else {
                this.disposer = () => dispose(node);
            }
        }

        track(this);
    }


    // Removes the nodes even when the slot was already released, by its owner or a heal
    dispose() {
        let { anchor, group, mode, textnode } = this;

        try {
            this.release();
        }
        finally {
            if (group) {
                if (mode === ANCHOR_MARKER) {
                    group.head = anchor;
                }

                detach(group);
                this.group = null;
            }
            else if (textnode?.parentNode) {
                detach({
                    head: (mode === ANCHOR_MARKER ? anchor : textnode) as Element,
                    tail: textnode as Element
                });
                this.textnode = null;
            }
            else if (mode === ANCHOR_MARKER) {
                anchor.remove();
            }
        }
    }

    // Out of the document after being seen in it, a run pauses until the end of the task tells a move from a removal,
    // then is resumed or released. A live run makes this slot the parent of the slots it builds.
    private live() {
        if (this.anchor.isConnected) {
            this.state |= MOUNTED;
        }
        else if (this.state & MOUNTED) {
            stale(this);
            return false;
        }

        if (!(this.state & OWNED)) {
            this.state |= OWNED;
            own(this);
        }

        return true;
    }

    release() {
        if (this.disposed) {
            return;
        }

        let { content, disposer } = this;

        this.content = null;
        this.disposed = true;

        // Owner disposal has usually stopped the effect already; stopping it again is a no-op
        try {
            disposer?.();
        }
        finally {
            if (content) {
                run(content);
            }
        }
    }

    update(value: unknown): void {
        let { anchor, content, group, mode, textnode } = this;

        value = unwrap(value);

        if (group) {
            if (value === this.value) {
                return;
            }

            detach(group);
            this.content = this.group = this.value = null;
        }

        if (typeof value !== 'object') {
            if (typeof value !== 'string') {
                // oxlint-disable-next-line typescript/no-base-to-string -- value is a primitive here; String() is the conversion intended
                value = String(value);
            }

            // Setting nodeValue queues a mutation even when the text is identical, so a rerun that lands on the text
            // already shown is compared against what this slot last wrote, without reading the DOM.
            if (textnode) {
                if (value !== this.value) {
                    textnode.nodeValue = value as string;
                }
            }
            else {
                textnode = this.textnode = text(value as string);
            }

            this.value = value;

            if (textnode.parentNode === null) {
                insert(anchor, mode, textnode);
            }
        }
        else {
            let fragment = render(value),
                head: Node | null,
                tail: Node | null;

            if (fragment.nodeType === 11) {
                head = fragment.firstChild;
                tail = fragment.lastChild;
            }
            else {
                head = fragment;
                tail = fragment;
            }

            if (textnode?.parentNode) {
                (textnode as ChildNode).remove();
                this.textnode = null;
            }

            this.value = null;

            if (head) {
                this.content = claim(fragment);
                this.group = {
                    head: head as Element,
                    tail: tail as Element
                };
                this.value = value;
                insert(anchor, mode, fragment);
            }
        }

        // The replaced content's cleanups run once the new content is in place
        if (group && content) {
            run(content);
        }
    }
}


export { EffectSlot, insert };
