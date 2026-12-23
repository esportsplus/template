import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, onCleanup, reactive } from '@esportsplus/reactivity';
import { ArraySlot } from '../../src/slot/array';


// Four or more changes made in one task are merged before any of them reaches the document
describe('slot/ArraySlot merged changes', () => {
    let built: string[],
        container: HTMLElement,
        released: string[];

    beforeEach(() => {
        built = [];
        released = [];
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        container.remove();
        vi.unstubAllGlobals();
    });


    function mount(values: string[], hook?: (value: string) => void) {
        let array = reactive(values),
            slot = new ArraySlot(array, (value) => {
                let row = document.createElement('p');

                hook?.(value);
                built.push(value);
                onCleanup(() => {
                    released.push(value);
                });
                row.textContent = value;

                return row;
            });

        container.appendChild(slot.fragment);
        built.length = 0;

        return { array, slot };
    }

    function rows() {
        return [...container.children].map((row) => row.textContent);
    }


    it('never builds a row added and removed again', () => {
        let { array } = mount(['a', 'b', 'c']);

        for (let i = 0; i < 100; i++) {
            array.push(`m${i}`);
            array.shift();
        }

        flush();

        expect(rows()).toEqual(['m97', 'm98', 'm99']);
        expect(built).toEqual(['m97', 'm98', 'm99']);
        expect(released).toEqual(['a', 'b', 'c']);
    });

    it('builds only the last value one place is set to', () => {
        let { array } = mount(['a', 'b', 'c']),
            [first, , last] = container.children;

        for (let i = 0; i < 50; i++) {
            array.$set(1, `v${i}`);
        }

        flush();

        expect(rows()).toEqual(['a', 'v49', 'c']);
        expect(built).toEqual(['v49']);
        expect(released).toEqual(['b']);
        expect(container.children[0]).toBe(first);
        expect(container.children[2]).toBe(last);
    });

    it('moves nothing when an even number of reversals cancel out', () => {
        let { array } = mount(['a', 'b', 'c', 'd']),
            nodes = [...container.children],
            observer = new MutationObserver(() => {});

        observer.observe(container, { childList: true });

        for (let i = 0; i < 6; i++) {
            array.reverse();
        }

        flush();

        expect(observer.takeRecords()).toHaveLength(0);
        expect([...container.children]).toEqual(nodes);
    });

    it('keeps the nodes of rows that stay through sorts, additions and removals', () => {
        let { array } = mount(['d', 'a', 'c', 'b']),
            nodes = new Map([...container.children].map((row) => [row.textContent, row]));

        array.push('e');
        array.sort();
        array.unshift('z');
        array.splice(2, 1);
        array.reverse();
        flush();

        expect(rows()).toEqual(['e', 'd', 'c', 'a', 'z']);
        expect(built.sort()).toEqual(['e', 'z']);
        expect(released).toEqual(['b']);

        for (let name of ['a', 'c', 'd']) {
            expect([...container.children]).toContain(nodes.get(name));
        }
    });

    it('builds what is left in the order it was added', () => {
        let { array } = mount([]);

        array.unshift('1');
        array.unshift('2');
        array.unshift('3');
        array.push('4');
        flush();

        expect(rows()).toEqual(['3', '2', '1', '4']);
        expect(built).toEqual(['1', '2', '3', '4']);
    });

    it('puts many scattered rows in their places', () => {
        let values = Array.from({ length: 200 }, (_, i) => String(i)),
            { array } = mount([...values]);

        for (let i = 0; i < 200; i += 10) {
            array.$set(i, `x${i}`);
            values[i] = `x${i}`;
        }

        flush();

        expect(rows()).toEqual(values);
        expect(built).toHaveLength(20);
    });

    it('leaves out a row whose template throws, and reports it', () => {
        let report = vi.fn();

        vi.stubGlobal('reportError', report);

        let { array } = mount(['a', 'b'], (value) => {
                if (value === 'bad') {
                    throw new Error('template');
                }
            });

        array.push('c');
        array.push('bad');
        array.push('d');
        array.push('e');
        flush();

        expect(rows()).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(report).toHaveBeenCalledTimes(1);
    });

    it('starts over from a clear among other changes', () => {
        let { array } = mount(['a', 'b']);

        array.push('c');
        array.clear();

        for (let name of ['d', 'e', 'f', 'g']) {
            array.push(name);
        }

        array.pop();
        flush();

        expect(rows()).toEqual(['d', 'e', 'f']);
        expect(built).toEqual(['d', 'e', 'f']);
        expect(released).toEqual(['a', 'b']);
    });

    it('releases what it built when a template disposes the slot', () => {
        let slot: ArraySlot<string>,
            mounted = mount(['a'], (value) => {
                if (value === 'stop') {
                    slot.dispose();
                }
            });

        slot = mounted.slot;

        for (let name of ['b', 'stop', 'c', 'd']) {
            mounted.array.push(name);
        }

        flush();

        expect(built).toEqual(['b', 'stop']);
        expect(released.sort()).toEqual(['a', 'b', 'stop']);
    });
});
