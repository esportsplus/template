import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, onCleanup, reactive } from '@esportsplus/reactivity';
import { ARRAY_SLOT } from '../../src/constants';
import { ArraySlot } from '../../src/slot/array';
import { ondisconnect } from '../../src/slot/cleanup';
import type { Element } from '../../src/types';


describe('slot/ArraySlot', () => {
    let container: HTMLElement;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        document.body.removeChild(container);
    });

    describe('construction', () => {
        it('creates ArraySlot from reactive array', () => {
            let arr = reactive([1, 2, 3] as number[]),
                slot = new ArraySlot(arr, (n) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = String(n);
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            expect(slot).toBeInstanceOf(ArraySlot);
        });

        it('has fragment property', () => {
            let arr = reactive([] as number[]),
                slot = new ArraySlot(arr, () => document.createDocumentFragment() as unknown as DocumentFragment);

            expect(slot.fragment).toBeInstanceOf(DocumentFragment);
        });

        it('is marked with ARRAY_SLOT symbol', () => {
            let arr = reactive([] as number[]),
                slot = new ArraySlot(arr, () => document.createDocumentFragment() as unknown as DocumentFragment);

            expect((slot as unknown as Record<symbol, boolean>)[ARRAY_SLOT]).toBe(true);
        });

        it('renders initial array items', () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(3);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });

        it('handles empty initial array', () => {
            let arr = reactive([] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment();

                    frag.appendChild(document.createTextNode(s));

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            expect(container.childNodes.length).toBe(1);
            expect(container.firstChild?.nodeType).toBe(Node.COMMENT_NODE);
        });
    });

    describe('length property', () => {
        it('returns initial array length', () => {
            let arr = reactive([1, 2, 3] as number[]),
                slot = new ArraySlot(arr, (n) => {
                    let frag = document.createDocumentFragment();

                    frag.appendChild(document.createTextNode(String(n)));

                    return frag as unknown as DocumentFragment;
                });

            expect(slot.length).toBe(3);
        });

        it('returns 0 for empty array', () => {
            let arr = reactive([] as number[]),
                slot = new ArraySlot(arr, (n) => {
                    let frag = document.createDocumentFragment();

                    frag.appendChild(document.createTextNode(String(n)));

                    return frag as unknown as DocumentFragment;
                });

            expect(slot.length).toBe(0);
        });
    });

    describe('push operation', () => {
        it('adds items to end', async () => {
            let arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.push('b', 'c');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(3);
            expect(spans[2].textContent).toBe('c');
        });
    });

    describe('pop operation', () => {
        it('removes last item', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.pop();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(2);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
        });
    });

    describe('shift operation', () => {
        it('removes first item', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.shift();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(2);
            expect(spans[0].textContent).toBe('b');
            expect(spans[1].textContent).toBe('c');
        });
    });

    describe('unshift operation', () => {
        it('adds items to beginning', async () => {
            let arr = reactive(['c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.unshift('a', 'b');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(3);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });
    });

    describe('splice operation', () => {
        it('removes items from middle', async () => {
            let arr = reactive(['a', 'b', 'c', 'd'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.splice(1, 2);

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(2);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('d');
        });

        it('inserts items at position', async () => {
            let arr = reactive(['a', 'd'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.splice(1, 0, 'b', 'c');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(4);
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });

        it('replaces items', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.splice(1, 1, 'x', 'y');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(4);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('x');
            expect(spans[2].textContent).toBe('y');
            expect(spans[3].textContent).toBe('c');
        });
    });

    describe('reverse operation', () => {
        it('reverses item order', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.reverse();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('c');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('a');
        });
    });

    describe('sort operation', () => {
        it('sorts items', async () => {
            let arr = reactive(['c', 'a', 'b'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.sort();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });
    });

    describe('clear operation', () => {
        it('removes all items via splice', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.splice(0, arr.length);

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(0);
        });
    });

    describe('concat operation', () => {
        it('adds concatenated items', async () => {
            let arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.concat(['b', 'c']);

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(3);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });
    });

    describe('template callback', () => {
        it('receives reactive item value', () => {
            let values: string[] = [],
                arr = reactive(['a', 'b', 'c'] as string[]);

            new ArraySlot(arr, (s) => {
                values.push(s);

                let frag = document.createDocumentFragment();

                frag.appendChild(document.createTextNode(s));

                return frag as unknown as DocumentFragment;
            });

            expect(values).toEqual(['a', 'b', 'c']);
        });
    });

    describe('multi-node templates', () => {
        it('handles templates with multiple root nodes', async () => {
            let arr = reactive([1, 2] as number[]),
                slot = new ArraySlot(arr, (n) => {
                    let frag = document.createDocumentFragment(),
                        span1 = document.createElement('span'),
                        span2 = document.createElement('span');

                    span1.textContent = `${n}a`;
                    span2.textContent = `${n}b`;
                    frag.appendChild(span1);
                    frag.appendChild(span2);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(4);
            expect(spans[0].textContent).toBe('1a');
            expect(spans[1].textContent).toBe('1b');
            expect(spans[2].textContent).toBe('2a');
            expect(spans[3].textContent).toBe('2b');
        });
    });

    describe('batched updates', () => {
        it('batches multiple operations', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.push('d');
            arr.push('e');
            arr.shift();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(4);
            expect(spans[0].textContent).toBe('b');
            expect(spans[3].textContent).toBe('e');
        });
    });

    describe('rapid successive operations', () => {
        it('batches push+push+pop in one pass', async () => {
            let arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.push('b');
            arr.push('c');
            arr.pop();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(2);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
        });

        it('batches unshift+pop+push in one pass', async () => {
            let arr = reactive(['b'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.unshift('a');
            arr.pop();
            arr.push('c');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(2);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('c');
        });
    });

    describe('empty array edge cases', () => {
        it('pop on empty array does not throw', async () => {
            let arr = reactive([] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.pop();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(0);
        });

        it('shift on empty array does not throw', async () => {
            let arr = reactive([] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.shift();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(0);
        });

        it('splice beyond bounds does not throw', async () => {
            let arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.splice(10, 5);

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(1);
            expect(spans[0].textContent).toBe('a');
        });
    });

    describe('large array operations', () => {
        it('pushes 50+ items and renders all correctly', async () => {
            let arr = reactive([] as number[]),
                slot = new ArraySlot(arr, (n) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = String(n);
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            let items: number[] = [];

            for (let i = 0; i < 60; i++) {
                items.push(i);
            }

            arr.push(...items);

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(60);
            expect(spans[0].textContent).toBe('0');
            expect(spans[59].textContent).toBe('59');
        });
    });

    describe('set operation', () => {
        it('replaces a single item by index via splice', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.splice(1, 1, 'x');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(3);
            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('x');
            expect(spans[2].textContent).toBe('c');
        });

        it('replaces first item by index via splice', async () => {
            let arr = reactive(['a', 'b'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.splice(0, 1, 'z');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(2);
            expect(spans[0].textContent).toBe('z');
            expect(spans[1].textContent).toBe('b');
        });

        it('replaces exactly one item via the $set event (B3)', async () => {
            let arr = reactive(['a', 'b', 'c', 'd', 'e'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.$set(2, 'x');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(5);
            expect(Array.from(spans).map(s => s.textContent)).toEqual(['a', 'b', 'x', 'd', 'e']);
        });
    });

    describe('argument-limit safety (B9)', () => {
        it('builds 200k groups without exceeding the call stack', async () => {
            let arr = reactive([] as number[]),
                slot = new ArraySlot(arr, () => {
                    let frag = document.createDocumentFragment();

                    frag.appendChild(document.createTextNode(''));

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            // oxlint-disable-next-line unicorn/no-new-array -- a sparse array is the case under test
            let items = new Array<number>(200000);

            for (let i = 0; i < items.length; i++) {
                items[i] = i;
            }

            expect(() => arr.concat(items)).not.toThrow();

            await Promise.resolve();

            expect(slot.length).toBe(200000);
        });
    });

    describe('moveBefore API', () => {
        it('sort uses moveBefore when available on parent', async () => {
            let arr = reactive(['c', 'a', 'b'] as string[]),
                moveBeforeCalls: [Node, Node | null][] = [],
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            (container as any).moveBefore = function (node: Node, ref: Node | null) {
                moveBeforeCalls.push([node, ref]);
                container.insertBefore(node, ref);
            };

            arr.sort();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
            expect(moveBeforeCalls.length).toBeGreaterThan(0);

            delete (container as any).moveBefore;
        });

        it('sort falls back to insertBefore without moveBefore', async () => {
            let arr = reactive(['c', 'a', 'b'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            expect('moveBefore' in container).toBe(false);

            arr.sort();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });

        it('reverse uses moveBefore when available via sync', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                moveBeforeCalls: [Node, Node | null][] = [],
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            (container as any).moveBefore = function (node: Node, ref: Node | null) {
                moveBeforeCalls.push([node, ref]);
                container.insertBefore(node, ref);
            };

            arr.reverse();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('c');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('a');
            expect(moveBeforeCalls.length).toBeGreaterThan(0);

            delete (container as any).moveBefore;
        });

        it('reverse falls back to fragment approach without moveBefore', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            expect('moveBefore' in container).toBe(false);

            arr.reverse();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('c');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('a');
        });

        it('moveBefore receives correct arguments during sort', async () => {
            let arr = reactive(['b', 'a'] as string[]),
                moveBeforeCalls: [string, string | null][] = [],
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    span.setAttribute('data-id', s);
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            (container as any).moveBefore = function (node: Node, ref: Node | null) {
                let nodeId = (node as HTMLElement).getAttribute?.('data-id') || '?',
                    refId = ref ? ((ref as HTMLElement).getAttribute?.('data-id') || '?') : null;

                moveBeforeCalls.push([nodeId, refId]);
                container.insertBefore(node, ref);
            };

            arr.sort();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(moveBeforeCalls.some(([n]) => n === 'a')).toBe(true);

            delete (container as any).moveBefore;
        });

        it('sort with moveBefore preserves node order for already-sorted LIS', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                moveBeforeCalls: [Node, Node | null][] = [],
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            (container as any).moveBefore = function (node: Node, ref: Node | null) {
                moveBeforeCalls.push([node, ref]);
                container.insertBefore(node, ref);
            };

            arr.sort();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');

            // Already sorted — LIS covers all nodes, no moves needed
            expect(moveBeforeCalls.length).toBe(0);

            delete (container as any).moveBefore;
        });
    });

    describe('disconnect cleanup', () => {
        it('cleans up nodes when cleared', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(3);

            arr.splice(0, arr.length);

            await Promise.resolve();

            spans = container.querySelectorAll('span');

            expect(spans.length).toBe(0);
        });

        it('removes nodes from DOM on pop', async () => {
            let arr = reactive(['a', 'b'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    span.setAttribute('data-value', s);
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            let removed = container.querySelector('span[data-value="b"]');

            expect(removed).not.toBeNull();

            arr.pop();

            await Promise.resolve();

            removed = container.querySelector('span[data-value="b"]');

            expect(removed).toBeNull();
            expect(container.querySelectorAll('span').length).toBe(1);
        });
    });

    describe('moveBefore connectivity guards', () => {
        let template = (s: string) => {
            let frag = document.createDocumentFragment(),
                span = document.createElement('span');

            span.textContent = s;
            frag.appendChild(span);

            return frag as unknown as DocumentFragment;
        };

        // Chrome 133+/Firefox 144+ throw when the target parent is disconnected.
        let throwingMoveBefore = (parent: HTMLElement) => {
            return function (node: Node, ref: Node | null) {
                if (!parent.isConnected) {
                    throw new Error('NotSupportedError: moveBefore target is disconnected');
                }

                parent.insertBefore(node, ref);
            };
        };

        it('sort on a detached parent falls back to insertBefore without throwing', async () => {
            let detached = document.createElement('div'),
                arr = reactive(['c', 'a', 'b'] as string[]),
                slot = new ArraySlot(arr, template);

            detached.appendChild(slot.fragment);
            (detached as any).moveBefore = throwingMoveBefore(detached);

            expect(detached.isConnected).toBe(false);

            arr.sort();

            await Promise.resolve();

            let spans = detached.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
        });

        it('reverse on a detached parent falls back to the fragment path without throwing', async () => {
            let detached = document.createElement('div'),
                arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, template);

            detached.appendChild(slot.fragment);
            (detached as any).moveBefore = throwingMoveBefore(detached);

            expect(detached.isConnected).toBe(false);

            arr.reverse();

            await Promise.resolve();

            let spans = detached.querySelectorAll('span');

            expect(spans[0].textContent).toBe('c');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('a');
        });

        it('sort on a connected parent still routes through moveBefore', async () => {
            let calls = 0,
                arr = reactive(['c', 'a', 'b'] as string[]),
                slot = new ArraySlot(arr, template);

            container.appendChild(slot.fragment);
            (container as any).moveBefore = function (node: Node, ref: Node | null) {
                if (!container.isConnected) {
                    throw new Error('NotSupportedError: moveBefore target is disconnected');
                }

                calls++;
                container.insertBefore(node, ref);
            };

            expect(container.isConnected).toBe(true);

            arr.sort();

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans[0].textContent).toBe('a');
            expect(spans[1].textContent).toBe('b');
            expect(spans[2].textContent).toBe('c');
            expect(calls).toBeGreaterThan(0);

            delete (container as any).moveBefore;
        });

        it('mount-time inserts never route through moveBefore', async () => {
            let calls = 0,
                arr = reactive(['b'] as string[]),
                slot = new ArraySlot(arr, template);

            container.appendChild(slot.fragment);
            (container as any).moveBefore = function (node: Node, ref: Node | null) {
                calls++;
                container.insertBefore(node, ref);
            };

            arr.push('c');
            arr.unshift('a');
            arr.splice(1, 0, 'x');

            await Promise.resolve();

            let spans = container.querySelectorAll('span');

            expect(spans.length).toBe(4);
            expect(calls).toBe(0);

            delete (container as any).moveBefore;
        });
    });

    describe('sole-child fast clear', () => {
        function tmpl(s: string) {
            let frag = document.createDocumentFragment(),
                span = document.createElement('span');

            span.textContent = s;
            frag.appendChild(span);

            return frag as unknown as DocumentFragment;
        }

        it('fires every row cleanup before the parent wipe, leaves only the marker, and re-anchors a following push', async () => {
            let arr = reactive(['a', 'b', 'c'] as string[]),
                cleanups = 0,
                spansAtCleanup: number[] = [],
                slot = new ArraySlot(arr, (value: string) => {
                    let frag = tmpl(value);

                    ondisconnect(frag.firstChild as unknown as Element, () => {
                        cleanups++;
                        spansAtCleanup.push(container.querySelectorAll('span').length);
                    });

                    return frag;
                }, true);

            container.appendChild(slot.fragment);

            expect(container.querySelectorAll('span').length).toBe(3);

            arr.clear();

            await Promise.resolve();

            expect(cleanups).toBe(3);
            expect(spansAtCleanup.every(count => count === 3)).toBe(true);
            expect(container.querySelectorAll('span').length).toBe(0);
            expect(container.childNodes.length).toBe(1);
            expect(container.firstChild?.nodeType).toBe(Node.COMMENT_NODE);

            arr.push('x');

            await Promise.resolve();

            let after = container.querySelectorAll('span');

            expect(after.length).toBe(1);
            expect(after[0].textContent).toBe('x');
        });

        it('is behaviourally identical to the unflagged clear (marker retained, rows gone, cleanups fired)', async () => {
            let flaggedCleanups = 0,
                unflaggedCleanups = 0,
                counted = (count: () => void) => (value: string) => {
                    let frag = tmpl(value);

                    ondisconnect(frag.firstChild as unknown as Element, count);

                    return frag;
                },
                flagged = reactive(['a', 'b'] as string[]),
                flaggedSlot = new ArraySlot(flagged, counted(() => flaggedCleanups++), true),
                unflagged = reactive(['a', 'b'] as string[]),
                unflaggedSlot = new ArraySlot(unflagged, counted(() => unflaggedCleanups++), false),
                flaggedHost = document.createElement('div'),
                unflaggedHost = document.createElement('div');

            container.appendChild(flaggedHost);
            container.appendChild(unflaggedHost);
            flaggedHost.appendChild(flaggedSlot.fragment);
            unflaggedHost.appendChild(unflaggedSlot.fragment);

            flagged.clear();
            unflagged.clear();

            await Promise.resolve();

            expect(flaggedCleanups).toBe(2);
            expect(unflaggedCleanups).toBe(2);
            expect(flaggedHost.querySelectorAll('span').length).toBe(0);
            expect(unflaggedHost.querySelectorAll('span').length).toBe(0);
            expect(flaggedHost.childNodes.length).toBe(1);
            expect(unflaggedHost.childNodes.length).toBe(1);
            expect(flaggedHost.firstChild?.nodeType).toBe(Node.COMMENT_NODE);
            expect(unflaggedHost.firstChild?.nodeType).toBe(Node.COMMENT_NODE);
        });

        it('clears a never-mounted flagged slot in its fragment (detached) state', async () => {
            let arr = reactive(['a', 'b'] as string[]),
                slot = new ArraySlot(arr, tmpl, true);

            expect(slot.fragment.querySelectorAll('span').length).toBe(2);

            arr.clear();

            await Promise.resolve();

            expect(slot.fragment.querySelectorAll('span').length).toBe(0);
            expect(slot.fragment.childNodes.length).toBe(1);
            expect(slot.fragment.firstChild?.nodeType).toBe(Node.COMMENT_NODE);
        });
    });

    describe('disposal hardening', () => {
        it('dispose cancels pending work, disposes row roots, and detaches subscriptions', async () => {
            let disposed = 0,
                arr = reactive(['a', 'b'] as string[]),
                slot = new ArraySlot(arr, () => {
                    onCleanup(() => disposed++);

                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = 'x';
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            expect(container.querySelectorAll('span').length).toBe(2);

            arr.push('c');
            slot.dispose();

            expect(disposed).toBe(2);

            await Promise.resolve();

            expect(container.querySelectorAll('span').length).toBe(2);

            arr.push('d');

            await Promise.resolve();

            expect(container.querySelectorAll('span').length).toBe(2);
        });

        it('releases a removed row in registration order while its nodes are still in place', () => {
            let calls: string[] = [],
                arr = reactive(['a', 'b'] as string[]),
                slot = new ArraySlot(arr, (value: string) => {
                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    frag.appendChild(span);
                    ondisconnect(span as unknown as Element, () => calls.push(value + '1:' + span.isConnected));
                    onCleanup(() => calls.push(value + '2'));

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.shift();
            flush();

            expect(calls).toEqual(['a1:true', 'a2']);
            expect(container.querySelectorAll('span').length).toBe(1);
        });

        it('releases every removed row when one row cleanup throws, still removes them, reports it and keeps applying changes', () => {
            let released: string[] = [],
                arr = reactive(['a', 'b', 'c'] as string[]),
                slot = new ArraySlot(arr, (value: string) => {
                    let frag = document.createDocumentFragment();

                    frag.appendChild(document.createElement('span'));
                    onCleanup(() => {
                        if (value === 'a') {
                            throw new Error('boom');
                        }

                        released.push(value);
                    });

                    return frag as unknown as DocumentFragment;
                });

            let reported: unknown[] = [];

            vi.stubGlobal('reportError', (error: unknown) => reported.push(error));
            container.appendChild(slot.fragment);
            arr.splice(0, 3);
            flush();

            expect(released).toEqual(['b', 'c']);
            expect(container.querySelectorAll('span').length).toBe(0);
            expect(reported).toHaveLength(1);
            expect(((reported[0] as Error).cause as Error).message).toBe('boom');

            arr.push('d');
            flush();

            expect(container.querySelectorAll('span').length).toBe(1);

            vi.unstubAllGlobals();
        });

        it('repeated disposal is a no-op', () => {
            let disposed = 0,
                arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, () => {
                    onCleanup(() => disposed++);

                    return document.createDocumentFragment().appendChild(document.createElement('i')).parentNode as DocumentFragment;
                });

            slot.dispose();
            slot.dispose();

            expect(disposed).toBe(1);
        });
    });

    describe('flush from reactivity', () => {
        it('applies queued operations synchronously, leaves nothing for the pending pass, and is a no-op when idle', async () => {
            let rendered: string[] = [],
                arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, (s) => {
                    rendered.push(s);

                    let frag = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = s;
                    frag.appendChild(span);

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);

            arr.push('b', 'c');

            expect(rendered).toEqual(['a']);

            flush();

            expect(rendered).toEqual(['a', 'b', 'c']);
            expect(container.querySelectorAll('span').length).toBe(3);
            expect(slot.length).toBe(3);

            flush();
            await Promise.resolve();

            expect(rendered).toEqual(['a', 'b', 'c']);
            expect(container.querySelectorAll('span').length).toBe(3);
        });

        it('is a no-op after dispose', () => {
            let arr = reactive(['a'] as string[]),
                slot = new ArraySlot(arr, () => {
                    let frag = document.createDocumentFragment();

                    frag.appendChild(document.createElement('span'));

                    return frag as unknown as DocumentFragment;
                });

            container.appendChild(slot.fragment);
            arr.push('b');
            slot.dispose();

            expect(() => flush()).not.toThrow();
        });
    });

    // The slot applies ReactiveArray events positionally, so each event must describe exactly what
    // the array did: a raw negative splice start or a skipped undefined-element pop desyncs the DOM
    describe('array event contract', () => {
        function mount(values: (string | undefined)[]) {
            let arr = reactive(values),
                slot = new ArraySlot(arr, (value) => {
                    let fragment = document.createDocumentFragment(),
                        span = document.createElement('span');

                    span.textContent = String(value);
                    fragment.appendChild(span);

                    return fragment;
                });

            container.appendChild(slot.fragment);

            return { arr, text: () => [...container.children].map((child) => child.textContent).join(',') };
        }

        it('places items from a negative-start splice where the array put them', async () => {
            let { arr, text } = mount(['a', 'b', 'c']);

            arr.splice(-1, 0, 'x');
            await Promise.resolve();

            expect(text()).toBe('a,b,x,c');
        });

        it('removes the row of a popped undefined element', async () => {
            let { arr, text } = mount(['a', undefined]);

            arr.pop();
            await Promise.resolve();

            expect(text()).toBe('a');
        });

        it('removes the row of a shifted undefined element', async () => {
            let { arr, text } = mount([undefined, 'a']);

            arr.shift();
            await Promise.resolve();

            expect(text()).toBe('a');
        });
    });

    // A one-row insert or replacement must leave the slot's rows in the array's order: every later change is
    // applied by position
    describe('single-row changes', () => {
        function mount(values: string[]) {
            let arr = reactive(values),
                released: string[] = [],
                slot = new ArraySlot(arr, (value) => {
                    let fragment = document.createDocumentFragment(),
                        first = document.createElement('span'),
                        second = document.createElement('i');

                    first.textContent = value;
                    second.textContent = value.toUpperCase();
                    fragment.append(first, second);
                    onCleanup(() => {
                        released.push(value);
                    });

                    return fragment;
                });

            container.appendChild(slot.fragment);

            return {
                arr,
                released,
                slot,
                text: () => [...container.children].map((child) => child.textContent).join('')
            };
        }

        it('inserts one row at the front, then removes by position', () => {
            let { arr, released, text } = mount(['a', 'b', 'c']);

            arr.unshift('x');
            flush();

            expect(text()).toBe('xXaAbBcC');

            arr.splice(1, 1);
            flush();

            expect(text()).toBe('xXbBcC');
            expect(released).toEqual(['a']);

            arr.shift();
            flush();

            expect(text()).toBe('bBcC');
            expect(released).toEqual(['a', 'x']);
        });

        it('inserts one row in the middle, then reverses', () => {
            let { arr, released, text } = mount(['a', 'b', 'c', 'd']);

            arr.splice(2, 0, 'x');
            flush();

            expect(text()).toBe('aAbBxXcCdD');

            arr.reverse();
            flush();

            expect(text()).toBe('dDcCxXbBaA');
            expect(released).toEqual([]);
        });

        it('inserts one row at the end through splice and push, then pops', () => {
            let { arr, released, text } = mount(['a', 'b']);

            arr.splice(2, 0, 'x');
            flush();
            arr.push('y');
            flush();

            expect(text()).toBe('aAbBxXyY');

            arr.pop();
            flush();
            arr.pop();
            flush();

            expect(text()).toBe('aAbB');
            expect(released).toEqual(['y', 'x']);
        });

        it('inserts one row into an empty slot', () => {
            let { arr, text } = mount([]);

            arr.unshift('x');
            flush();

            expect(text()).toBe('xX');

            arr.splice(0, 0, 'w');
            flush();

            expect(text()).toBe('wWxX');
        });

        it('replaces one row at each position, releasing only the row replaced', () => {
            let { arr, released, text } = mount(['a', 'b', 'c']);

            arr.$set(0, 'x');
            flush();

            expect(text()).toBe('xXbBcC');
            expect(released).toEqual(['a']);

            arr.$set(2, 'z');
            flush();

            expect(text()).toBe('xXbBzZ');
            expect(released).toEqual(['a', 'c']);

            arr.$set(1, 'y');
            flush();

            expect(text()).toBe('xXyYzZ');
            expect(released).toEqual(['a', 'c', 'b']);

            arr.sort((a, b) => b.localeCompare(a));
            flush();

            expect(text()).toBe('zZyYxX');

            arr.splice(1, 1);
            flush();

            expect(text()).toBe('zZxX');
            expect(released).toEqual(['a', 'c', 'b', 'y']);
        });

        it('replaces several rows with one, and one row with several', () => {
            let { arr, released, text } = mount(['a', 'b', 'c', 'd']);

            arr.splice(1, 2, 'x');
            flush();

            expect(text()).toBe('aAxXdD');
            expect(released).toEqual(['b', 'c']);

            arr.splice(1, 1, 'y', 'z');
            flush();

            expect(text()).toBe('aAyYzZdD');

            arr.splice(3, 1);
            flush();

            expect(text()).toBe('aAyYzZ');
            expect(released).toEqual(['b', 'c', 'x', 'd']);
        });

        it('leaves rows alone through a sort that moves none, then changes by position', () => {
            let { arr, released, text } = mount(['a', 'b', 'c', 'd']),
                before = [...container.childNodes];

            arr.sort((x, y) => x.localeCompare(y));
            flush();

            expect(text()).toBe('aAbBcCdD');
            expect([...container.childNodes]).toEqual(before);

            arr.splice(1, 1);
            flush();
            arr.sort((x, y) => y.localeCompare(x));
            flush();

            expect(text()).toBe('dDcCaA');
            expect(released).toEqual(['b']);

            arr.pop();
            flush();

            expect(text()).toBe('dDcC');
            expect(released).toEqual(['b', 'a']);
        });

        it('applies several single-row changes made in one task', () => {
            let { arr, released, text } = mount(['a', 'b', 'c']);

            arr.unshift('w');
            arr.splice(2, 0, 'x');
            arr.$set(4, 'y');
            arr.push('z');
            flush();

            expect(text()).toBe('wWaAxXbByYzZ');
            expect(released).toEqual(['c']);

            arr.splice(0, arr.length);
            flush();

            expect(text()).toBe('');
            expect(released).toEqual(['c', 'w', 'a', 'x', 'b', 'y', 'z']);
        });
    });
});
