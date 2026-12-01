import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effect, flush, read, root, signal, write } from '@esportsplus/reactivity';
import { CLEANUP } from '../../src/constants';
import { adopt, claim, detach, ondisconnect, own, release, sweep, throws } from '../../src/slot/cleanup';
import type { Slot } from '../../src/slot/cleanup';
import { EffectSlot } from '../../src/slot/effect';
import { marker } from '../../src/utilities';
import type { Element, SlotGroup } from '../../src/types';


type Group = Slot & SlotGroup;


// A group owned the way an array row is: a root of its own, with the group as the slot being built
function owned(head: Node, tail: Node, build: () => void = () => {}): Group {
    let group = {
            anchor: head,
            disposed: false,
            head,
            release: null,
            state: 0,
            tail,
            within: null
        } as unknown as Group;

    root((dispose) => {
        own(group);
        group.release = dispose;
        build();
    });

    return group;
}

// A seeded generator, so a failing sequence replays
function random(seed: number) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;

        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);

        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function tick() {
    return new Promise<void>(resolve => queueMicrotask(resolve));
}


describe('slot/cleanup', () => {
    let container: HTMLElement;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        container.remove();
        vi.restoreAllMocks();
    });

    describe('ondisconnect', () => {
        it('registers on the owner of the slot being built, not on the node', () => {
            let element = document.createElement('div') as unknown as Element,
                cleanup = vi.fn(),
                group = owned(element, element, () => ondisconnect(element, cleanup));

            expect(element[CLEANUP]).toBeUndefined();
            expect(cleanup).not.toHaveBeenCalled();

            group.release();

            expect(cleanup).toHaveBeenCalledTimes(1);
        });

        it('registers on a reactivity owner the caller runs under, and runs once', async () => {
            let element = document.createElement('div') as unknown as Element,
                cleanup = vi.fn(),
                stop = root((dispose) => {
                    ondisconnect(element, cleanup);
                    return dispose;
                });

            stop();

            expect(cleanup).toHaveBeenCalledTimes(1);

            await tick();
            container.appendChild(element as unknown as Node);
            sweep();
            element.remove();
            sweep();

            expect(cleanup).toHaveBeenCalledTimes(1);
        });

        it('keeps a cleanup made in a detached root inside a slot build, rather than losing it', () => {
            let element = document.createElement('div') as unknown as Element,
                cleanup = vi.fn(),
                group = owned(element, element, () => {
                    root(() => ondisconnect(element, cleanup));
                });

            group.release();

            expect(cleanup).not.toHaveBeenCalled();
            expect(element[CLEANUP]).toHaveLength(1);

            (element[CLEANUP] as VoidFunction[])[0]();

            expect(cleanup).toHaveBeenCalledTimes(1);
        });

        it('keeps cleanups of content built outside any owner on the node, in order', () => {
            let element = document.createElement('div') as unknown as Element,
                calls: number[] = [];

            ondisconnect(element, () => calls.push(1));
            ondisconnect(element, () => calls.push(2));

            let fns = element[CLEANUP] as VoidFunction[];

            expect(fns).toHaveLength(2);

            fns[0]();
            fns[1]();

            expect(calls).toEqual([1, 2]);
        });
    });

    describe('release', () => {
        it('releases the owner in registration order and marks the slot disposed, once', () => {
            let element = document.createElement('div') as unknown as Element,
                calls: string[] = [],
                group = owned(element, element, () => {
                    ondisconnect(element, () => calls.push('1'));
                    ondisconnect(element, () => calls.push('2'));
                    ondisconnect(element, () => calls.push('3'));
                });

            expect(release(group, null)).toBeNull();
            expect(release(group, null)).toBeNull();
            expect(calls).toEqual(['1', '2', '3']);
            expect(group.disposed).toBe(true);
        });

        it('runs every cleanup when one throws and hands the error back', () => {
            let element = document.createElement('div') as unknown as Element,
                calls: string[] = [],
                group = owned(element, element, () => {
                    ondisconnect(element, () => calls.push('a'));
                    ondisconnect(element, () => { throw new Error('boom'); });
                    ondisconnect(element, () => calls.push('b'));
                }),
                errors = release(group, null);

            expect(calls).toEqual(['a', 'b']);
            expect(errors).toHaveLength(1);
            expect(() => throws(errors)).toThrow('boom');
            expect(group.disposed).toBe(true);
        });

        it('cascades into everything nested without walking the DOM', () => {
            let outer = document.createElement('div') as unknown as Element,
                inner = document.createElement('span') as unknown as Element,
                anchor = marker.cloneNode() as unknown as Element,
                cleanup = vi.fn(),
                runs = 0,
                s = signal(0);

            outer.appendChild(inner as unknown as Node);
            inner.appendChild(anchor as unknown as Node);
            container.appendChild(outer as unknown as Node);

            let group = owned(outer, outer, () => {
                    ondisconnect(inner, cleanup);
                    new EffectSlot(anchor, () => { runs++; return read(s); });
                    effect(() => { read(s); });
                });

            let walker = vi.spyOn(document, 'createTreeWalker');

            release(group, null);
            write(s, 1);
            flush();

            expect(cleanup).toHaveBeenCalledTimes(1);
            expect(runs).toBe(1);
            expect(walker).not.toHaveBeenCalled();
        });
    });

    describe('detach', () => {
        it('removes a single node', () => {
            let element = document.createElement('div') as unknown as Element;

            container.appendChild(element as unknown as Node);
            detach({ head: element, tail: element });

            expect(container.children.length).toBe(0);
        });

        it('removes a range, text and comment nodes included, and nothing past it', () => {
            let first = document.createElement('span') as unknown as Element,
                last = document.createElement('span') as unknown as Element,
                after = document.createElement('p');

            container.append(first as unknown as Node, document.createTextNode('text'), document.createComment('c'), last as unknown as Node, after);
            detach({ head: first, tail: last });

            expect(container.childNodes.length).toBe(1);
            expect(container.firstChild).toBe(after);
        });
    });

    describe('content built outside any owner', () => {
        it('is adopted by the owner inserting it in the same task', () => {
            let content = document.createElement('div') as unknown as Element,
                inner = document.createElement('span') as unknown as Element,
                cleanup = vi.fn(),
                stray = document.createElement('p') as unknown as Element,
                strayCleanup = vi.fn();

            content.appendChild(inner as unknown as Node);
            ondisconnect(inner, cleanup);
            ondisconnect(stray, strayCleanup);

            let stop = root((dispose) => {
                    adopt(content as unknown as Node);
                    return dispose;
                });

            expect(inner[CLEANUP]).toBeUndefined();
            expect(stray[CLEANUP]).toHaveLength(1);

            stop();

            expect(cleanup).toHaveBeenCalledTimes(1);
            expect(strayCleanup).not.toHaveBeenCalled();
        });

        it('claims only the nodes inside the content', () => {
            let fragment = document.createDocumentFragment(),
                inside = document.createElement('div') as unknown as Element,
                outside = document.createElement('div') as unknown as Element;

            fragment.appendChild(inside as unknown as Node);
            ondisconnect(inside, () => {});
            ondisconnect(inside, () => {});
            ondisconnect(outside, () => {});

            expect(claim(fragment)).toHaveLength(2);
            expect(claim(fragment)).toBeNull();
            expect(outside[CLEANUP]).toHaveLength(1);
        });

        it('is released once mounted and then removed, if never adopted', async () => {
            let element = document.createElement('div') as unknown as Element,
                cleanup = vi.fn();

            ondisconnect(element, cleanup);
            await tick();

            sweep();

            expect(cleanup).not.toHaveBeenCalled();

            container.appendChild(element as unknown as Node);
            sweep();
            element.remove();
            sweep();

            expect(cleanup).toHaveBeenCalledTimes(1);
            expect(element[CLEANUP]).toBeUndefined();
        });

        it('is never released while never mounted', async () => {
            let element = document.createElement('div') as unknown as Element,
                cleanup = vi.fn();

            ondisconnect(element, cleanup);
            await tick();

            for (let i = 0; i < 100; i++) {
                sweep();
            }

            expect(cleanup).not.toHaveBeenCalled();
            expect(element[CLEANUP]).toHaveLength(1);
        });
    });

    describe('claim', () => {
        let labels: Map<VoidFunction, string>;

        function el(tag = 'div', ...children: Node[]): HTMLElement {
            let element = document.createElement(tag);

            element.append(...children);

            return element;
        }

        function fragment(...children: Node[]): DocumentFragment {
            let f = document.createDocumentFragment();

            f.append(...children);

            return f;
        }

        function held(node: Node): VoidFunction[] | undefined {
            return (node as unknown as Element)[CLEANUP] as VoidFunction[] | undefined;
        }

        function names(fns: VoidFunction[] | null): string[] | null {
            return fns === null ? null : fns.map(fn => labels.get(fn)!);
        }

        // Each label a cleanup of its own, registered with no owner running
        function pending(node: Node, ...names: string[]) {
            for (let i = 0, n = names.length; i < n; i++) {
                let fn = () => {};

                labels.set(fn, names[i]);
                ondisconnect(node as unknown as Element, fn);
            }
        }

        beforeEach(() => {
            labels = new Map();
            // Settles what earlier tests left pending: none of it is claimable afterwards
            sweep();
        });

        it('takes what is inside the content in the order a swap-remove scan reaches it', () => {
            let a = el(), b = el(), c = el(), d = el(), e = el(),
                holder = el('div', a, c, d),
                f = fragment(b, e);

            pending(a, 'a');
            pending(b, 'b1', 'b2');
            pending(c, 'c');
            pending(d, 'd');
            pending(e, 'e');

            // [a b c d e]: b is taken and e, moved into its place, is taken next; d then fills it and stays
            expect(names(claim(f))).toEqual(['b1', 'b2', 'e']);
            // [a d c]: a is taken, c moves into its place, then d
            expect(names(claim(holder))).toEqual(['a', 'c', 'd']);
            expect(claim(holder)).toBeNull();
            expect(claim(f)).toBeNull();
        });

        it('leaves what remains in the order the swaps put it', () => {
            let a = el(), b = el(), c = el(), d = el(), e = el(),
                holder = el('div', a, c, d, e),
                f = fragment(b);

            pending(a, 'a');
            pending(b, 'b');
            pending(c, 'c');
            pending(d, 'd');
            pending(e, 'e');

            expect(names(claim(f))).toEqual(['b']);
            // [a e c d]: a is taken, d fills its place, then c, then e
            expect(names(claim(holder))).toEqual(['a', 'd', 'c', 'e']);
        });

        it('takes the content node itself, and nothing that contains the content', () => {
            let inner = el(),
                outer = el('div', inner);

            pending(outer, 'outer');
            pending(inner, 'inner');

            expect(names(claim(inner))).toEqual(['inner']);
            expect(held(outer)).toHaveLength(1);
            expect(names(claim(outer))).toEqual(['outer']);
        });

        it('hands a nested insertion its own, and the enclosing one the rest', () => {
            let deep = el('i'),
                inner = el('span', deep),
                outer = el('div', inner),
                f = fragment(outer);

            pending(outer, 'outer');
            pending(deep, 'deep');
            pending(inner, 'inner');

            expect(names(claim(inner))).toEqual(['deep', 'inner']);
            expect(names(claim(f))).toEqual(['outer']);
        });

        it('hands everything to an enclosing insertion that claims first', () => {
            let deep = el('i'),
                inner = el('span', deep),
                outer = el('div', inner);

            pending(deep, 'deep');
            pending(outer, 'outer');
            pending(inner, 'inner');

            expect(names(claim(outer))).toEqual(['deep', 'inner', 'outer']);
            expect(claim(inner)).toBeNull();
        });

        it('hands sibling insertions only their own, whatever order they were registered in', () => {
            let a1 = el(), a2 = el(), b1 = el(), b2 = el(),
                first = fragment(a1, a2),
                second = fragment(b1, b2);

            pending(b1, 'b1');
            pending(a1, 'a1');
            pending(b2, 'b2');
            pending(a2, 'a2');

            expect(names(claim(second))).toEqual(['b1', 'b2']);
            expect(names(claim(first))).toEqual(['a2', 'a1']);
        });

        it('takes text and comment nodes', () => {
            let comment = document.createComment(''),
                text = document.createTextNode('t'),
                f = fragment(el('div', text), comment);

            pending(text, 'text');
            pending(comment, 'comment');

            expect(names(claim(f))).toEqual(['text', 'comment']);
        });

        it('does not reach into a shadow root or a template\'s content', () => {
            let host = el(),
                shadowed = el(),
                templated = el(),
                tpl = document.createElement('template');

            host.attachShadow({ mode: 'open' }).appendChild(shadowed);
            tpl.content.appendChild(templated);
            pending(shadowed, 'shadowed');
            pending(templated, 'templated');

            expect(claim(fragment(host, tpl))).toBeNull();
            expect(names(claim(host.shadowRoot!))).toEqual(['shadowed']);
            expect(names(claim(tpl.content))).toEqual(['templated']);
        });

        it('returns null and leaves every cleanup in place when nothing is inside', () => {
            let stray = el(),
                content = fragment(el(), el());

            pending(stray, 'stray1', 'stray2');

            expect(claim(content)).toBeNull();
            expect(held(stray)).toHaveLength(2);
            expect(names(claim(fragment(stray)))).toEqual(['stray1', 'stray2']);
        });

        it('takes nodes where they are now, not where they were registered', () => {
            let moved = el(),
                from = fragment(moved),
                to = el(),
                connected = el();

            pending(moved, 'moved');
            to.appendChild(moved);

            expect(claim(from)).toBeNull();
            expect(names(claim(to))).toEqual(['moved']);

            pending(connected, 'connected');
            container.appendChild(connected);

            expect(names(claim(container))).toEqual(['connected']);
        });

        it('takes a node registered again after a claim, with only its new cleanups', () => {
            let node = el(),
                f = fragment(node);

            pending(node, 'first');

            expect(names(claim(f))).toEqual(['first']);

            pending(node, 'second');

            expect(names(claim(f))).toEqual(['second']);
        });

        it('never takes what a sweep settled, even when it gains cleanups', () => {
            let node = el(),
                f = fragment(node);

            pending(node, 'settled');
            sweep();
            pending(node, 'late');

            expect(claim(f)).toBeNull();
            expect(names(held(node)!)).toEqual(['settled', 'late']);
        });

        it('takes a node registered again once a sweep released it', () => {
            let node = el(),
                cleanup = vi.fn();

            vi.spyOn(console, 'warn').mockImplementation(() => {});
            ondisconnect(node as unknown as Element, cleanup);
            sweep();
            container.appendChild(node);
            sweep();
            node.remove();
            sweep();

            expect(cleanup).toHaveBeenCalledTimes(1);

            pending(node, 'again');

            expect(names(claim(fragment(node)))).toEqual(['again']);
        });

        it('hands adopted cleanups to the running owner in claim order', () => {
            let a = el(), b = el(), c = el(),
                calls: string[] = [],
                content = fragment(a, c);

            ondisconnect(a as unknown as Element, () => calls.push('a'));
            ondisconnect(b as unknown as Element, () => calls.push('b'));
            ondisconnect(c as unknown as Element, () => calls.push('c'));

            // Nothing is running: they stay pending
            adopt(content);

            let stop = root((dispose) => {
                    adopt(content);
                    return dispose;
                });

            stop();

            expect(calls).toEqual(['a', 'c']);
            expect(held(b)).toHaveLength(1);
        });

        it('matches a swap-remove scan of every pending node over random trees, moves and claims', () => {
            let taken = 0;

            for (let seed = 1; seed <= 40; seed++) {
                let next = random(seed),
                    nodes: Node[] = [],
                    order: Node[] = [],
                    roots: Node[] = [],
                    registered = new Set<Node>(),
                    count = 0;

                for (let i = 0, n = 2 + Math.floor(next() * 4); i < n; i++) {
                    let r = next() < 0.5 ? fragment() : el();

                    roots.push(r);
                    nodes.push(r);
                }

                for (let i = 0, n = 20 + Math.floor(next() * 400); i < n; i++) {
                    let parents = nodes.filter(node => node.nodeType !== 3 && node.nodeType !== 8),
                        kind = next(),
                        node: Node = kind < 0.7 ? el() : kind < 0.85 ? document.createTextNode('') : document.createComment('');

                    parents[Math.floor(next() * parents.length)].appendChild(node);
                    nodes.push(node);
                }

                for (let step = 0; step < 600; step++) {
                    let action = next(),
                        node = nodes[Math.floor(next() * nodes.length)];

                    if (action < 0.6) {
                        if (!registered.has(node)) {
                            registered.add(node);
                            order.push(node);
                        }

                        pending(node, `${seed}:${count++}`);
                    }
                    else if (action < 0.7) {
                        let target = nodes[Math.floor(next() * nodes.length)];

                        if (target.nodeType !== 3 && target.nodeType !== 8 && node.nodeType !== 11 && !node.contains(target)) {
                            target.appendChild(node);
                        }
                    }
                    else {
                        let content = action < 0.72 ? roots[Math.floor(next() * roots.length)] : node,
                            expected: string[] = [];

                        // The scan claim() has always run, over a copy of what is pending in registration order
                        for (let i = 0; i < order.length; i++) {
                            if (!content.contains(order[i])) {
                                continue;
                            }

                            expected.push(...names(held(order[i])!)!);
                            registered.delete(order[i]);
                            order[i--] = order[order.length - 1];
                            order.pop();
                        }

                        expect(names(claim(content)) ?? []).toEqual(expected);
                        taken += expected.length;
                    }
                }

                sweep();
            }

            expect(taken).toBeGreaterThan(10000);
        });
    });
});
