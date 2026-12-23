import { owner, Reactive, root } from '@esportsplus/reactivity';
import type { ArrayOp } from '@esportsplus/reactivity';
import { ARRAY_SLOT } from '../constants';
import { Element, SlotGroup } from '../types';
import { clone, EMPTY_FRAGMENT, marker, untracked } from '../utilities';
import { detach, ondisconnect, own, release, report, throws, track } from './cleanup';
import type { Owner, Slot } from './cleanup';


// A row: its nodes and the root that owns everything its template bound
type Item = Slot & SlotGroup & {
    // Its place among the rows before a batch that sorts, the order their nodes are in
    order: number;
};


const EMPTY: never[] = [];

// Up to this many new rows are looked up in the list one by one; past it one walk over the list finds them all
const FEW = 8;

// Fewer changes than this land one by one: merging them costs more than the rows it could save
const MERGE = 4;


// A row a batch adds, built once every change of the batch is in, unless one of them removed it again. It reads as
// disposed, so a slot released meanwhile passes over it.
class Pending<T> {
    disposed = true;
    dropped = false;
    item: Item | null = null;


    constructor(readonly value: T) {}
}


// Releases rows and leaves their nodes in place
function dispose(items: Item[]) {
    throws(releases(items));
}

// Marks in 'keep' the positions of one longest increasing run of 'arr', and returns how many it holds
function lis(arr: number[], keep: Uint8Array): number {
    let n = arr.length;

    if (n === 0) {
        return 0;
    }

    let ends = new Int32Array(n),
        predecessors = new Int32Array(n),
        len = 0;

    for (let i = 0; i < n; i++) {
        let lo = 0,
            hi = len,
            val = arr[i];

        while (lo < hi) {
            let mid = (lo + hi) >> 1;

            if (arr[ends[mid]] < val) {
                lo = mid + 1;
            }
            else {
                hi = mid;
            }
        }

        ends[lo] = i;
        predecessors[i] = lo > 0 ? ends[lo - 1] : -1;

        if (lo >= len) {
            len = lo + 1;
        }
    }

    let idx = ends[len - 1];

    for (let i = len - 1; i >= 0; i--) {
        keep[idx] = 1;
        idx = predecessors[idx];
    }

    return len;
}


function releases(items: Item[]): unknown[] | null {
    let errors: unknown[] | null = null;

    for (let i = 0, n = items.length; i < n; i++) {
        errors = release(items[i], errors);
    }

    return errors;
}

// Releases rows, then removes their nodes
function remove(items: Item[]) {
    let errors = releases(items);

    for (let i = 0, n = items.length; i < n; i++) {
        detach(items[i]);
    }

    throws(errors);
}


class ArraySlot<T> implements Slot {
    anchor: Element;
    disposed = false;
    private nodes: Item[] = [];
    private soleChild: boolean;
    state = 0;
    private template: (value: T) => Item;
    private unroot: VoidFunction;
    private unsubscribe: VoidFunction[] = [];
    within: Owner | null;

    readonly fragment: DocumentFragment;


    // 'managed': the slot's owner (a VirtualSlot) disposes it, so it registers nothing on the running owner
    constructor(private array: Reactive<T[]>, template: (value: T) => DocumentFragment | globalThis.Element | Text, soleChild: boolean = false, managed: boolean = false) {
        let fragment = this.fragment = clone(EMPTY_FRAGMENT),
            node!: Owner;

        this.anchor = marker.cloneNode() as unknown as Element;
        this.soleChild = soleChild;
        this.within = owner();
        // The owner rows are made within, so this slot is their parent; it owns nothing, the rows being roots of their own
        this.unroot = root((dispose) => {
            node = owner()!;
            own(this);

            return dispose;
        });
        // Each row gets a root of its own, outside any owner: rows come and go with the array, and dispose()
        // releases the ones left
        this.template = function (data) {
            let item = {
                    anchor: null,
                    disposed: false,
                    head: null,
                    order: 0,
                    release: null,
                    state: 0,
                    tail: null,
                    within: node
                } as unknown as Item,
                frag = root((dispose) => {
                    own(item);
                    item.release = dispose;

                    return template(data);
                });

            // A single-root row is its element, with no fragment around it
            if (frag.nodeType === 11) {
                item.anchor = item.head = frag.firstChild as unknown as Element;
                item.tail = frag.lastChild as unknown as Element;
            }
            else {
                item.anchor = item.head = item.tail = frag as unknown as Element;
            }

            fragment.append(frag);

            return item;
        };

        fragment.append(this.anchor);

        if (!managed) {
            ondisconnect(this.anchor, () => this.dispose());
            track(this);
        }

        if (untracked(array).length) {
            root(() => {
                this.nodes = this.rows();
            });
        }

        // Every change made in a task lands in one pass inside the reactivity pass that follows it; flush() settles it
        this.unsubscribe.push(array.on('batch', (ops) => this.apply(ops)));
    }


    private apply(ops: ArrayOp<T>[]) {
        if (this.disposed) {
            return;
        }

        let errors: unknown[] | null = null;

        // A change that throws (a released row's cleanup) is reported, never thrown: the array drops a listener that
        // throws, and the next change still has to land
        root(() => {
            let i = 0,
                n = ops.length;

            // A clear drops the changes before it, so it can only come first, where the whole list can go at once
            while (i < n && (n - i < MERGE || ops[i].op === 'clear')) {
                try {
                    this.change(ops[i++]);
                }
                catch (e) {
                    (errors ??= []).push(e);
                }
            }

            if (i < n) {
                errors = this.merge(ops, i, errors);
            }
        });

        report(errors);
    }

    private change(op: ArrayOp<T>) {
        let n = this.nodes.length;

        switch (op.op) {
            case 'clear':
                this.clear();
                break;
            case 'concat':
            case 'push':
                this.splice(n, 0, op.items);
                break;
            case 'pop':
                this.splice(n - 1, 1, EMPTY);
                break;
            case 'reverse': {
                // oxlint-disable-next-line unicorn/no-new-array -- preallocated to its final length, every slot is written next
                let order = new Array<number>(n);

                for (let i = 0; i < n; i++) {
                    order[i] = n - 1 - i;
                }

                this.sort(order);
                break;
            }
            case 'set':
                this.splice(op.index, 1, [op.item]);
                break;
            case 'shift':
                this.splice(0, 1, EMPTY);
                break;
            case 'sort':
                this.sort(op.order);
                break;
            case 'splice':
                this.splice(op.start, op.deleteCount, op.items);
                break;
            case 'unshift':
                this.splice(0, 0, op.items);
                break;
        }
    }

    private clear() {
        if (this.soleChild) {
            let parent = this.anchor.parentNode;

            if (parent) {
                dispose(this.nodes.splice(0));
                parent.textContent = '';
                parent.append(this.anchor);
                return;
            }
        }

        remove(this.nodes.splice(0));
    }

    dispose() {
        if (this.disposed) {
            return;
        }

        this.disposed = true;

        let unsubscribe = this.unsubscribe;

        this.unsubscribe = [];

        for (let i = 0, n = unsubscribe.length; i < n; i++) {
            unsubscribe[i]();
        }

        try {
            dispose(this.nodes.splice(0));
        }
        finally {
            this.unroot();
        }
    }

    // The node a row inserted after 'index' goes after
    private last(index: number) {
        let node = this.nodes[index];

        return node ? node.tail : this.anchor;
    }

    // Makes every change of 'ops' from 'from' on to the list of rows before any reaches the document: rows removed are
    // released, the rows added that are still there are built, in the order they were added, and only then are nodes
    // placed. A row added and removed within the batch is never built, and any number of sorts moves each row once.
    private merge(ops: ArrayOp<T>[], from: number, errors: unknown[] | null): unknown[] | null {
        let added: Pending<T>[] = [],
            // The rows before 'head', and the last 'tail' rows, are where they were
            head = this.nodes.length,
            nodes = this.nodes as (Item | Pending<T>)[],
            removed: Item[] = [],
            sorted = false,
            tail = head;

        const drop = (row: Item | Pending<T>) => {
            if (row instanceof Pending) {
                row.dropped = true;
            }
            else {
                removed.push(row);
            }
        };

        const pend = (value: T) => {
            let row = new Pending(value);

            added.push(row);

            return row;
        };

        const splice = (start: number, count: number, items: T[]) => {
            let length = nodes.length,
                n = items.length;

            if (start < 0) {
                start = 0;
            }
            else if (start > length) {
                start = length;
            }

            if (count > length - start) {
                count = length - start;
            }

            if (start < head) {
                head = start;
            }

            if (length - start - count < tail) {
                tail = length - start - count;
            }

            for (let i = start, end = start + count; i < end; i++) {
                drop(nodes[i]);
            }

            if (n === count) {
                for (let i = 0; i < n; i++) {
                    nodes[start + i] = pend(items[i]);
                }
            }
            else if (n === 0) {
                if (start === 0 && count === 1) {
                    nodes.shift();
                }
                else {
                    nodes.splice(start, count);
                }
            }
            else if (n === 1) {
                nodes.splice(start, count, pend(items[0]));
            }
            else {
                let rest = nodes.splice(start);

                for (let i = 0; i < n; i++) {
                    nodes.push(pend(items[i]));
                }

                for (let i = count, m = rest.length; i < m; i++) {
                    nodes.push(rest[i]);
                }
            }
        };

        // Returns whether the order fits the rows; if it does not, they are the array's as it stands, every change in
        const sort = (order: number[]) => {
            let n = nodes.length;

            if (order.length !== n) {
                splice(0, n, this.array.slice());
                return false;
            }

            // No sort has moved the rows the batch found, so they are still in the order their nodes are
            if (!sorted) {
                sorted = true;

                for (let i = 0; i < n; i++) {
                    let row = nodes[i];

                    if (!(row instanceof Pending)) {
                        row.order = i;
                    }
                }
            }

            // oxlint-disable-next-line unicorn/no-new-array -- preallocated to its final length, every slot is written next
            let next = new Array<Item | Pending<T>>(n);

            for (let i = 0; i < n; i++) {
                next[i] = nodes[order[i]];
            }

            head = tail = 0;
            nodes = next;

            return true;
        };

        for (let i = from, n = ops.length; i < n; i++) {
            let fits = true,
                op = ops[i];

            switch (op.op) {
                case 'clear':
                    splice(0, nodes.length, EMPTY);
                    break;
                case 'concat':
                case 'push':
                    splice(nodes.length, 0, op.items);
                    break;
                case 'pop':
                    splice(nodes.length - 1, 1, EMPTY);
                    break;
                case 'reverse': {
                    let m = nodes.length,
                        // oxlint-disable-next-line unicorn/no-new-array -- preallocated to its final length, every slot is written next
                        order = new Array<number>(m);

                    for (let j = 0; j < m; j++) {
                        order[j] = m - 1 - j;
                    }

                    fits = sort(order);
                    break;
                }
                case 'set':
                    splice(op.index, 1, [op.item]);
                    break;
                case 'shift':
                    splice(0, 1, EMPTY);
                    break;
                case 'sort':
                    fits = sort(op.order);
                    break;
                case 'splice':
                    splice(op.start, op.deleteCount, op.items);
                    break;
                case 'unshift':
                    splice(0, 0, op.items);
                    break;
            }

            if (!fits) {
                break;
            }
        }

        this.nodes = nodes as Item[];

        try {
            remove(removed);
        }
        catch (e) {
            (errors ??= []).push(e);
        }

        let live: Pending<T>[] = [];

        for (let i = 0, n = added.length; i < n; i++) {
            let row = added[i];

            if (row.dropped) {
                continue;
            }

            live.push(row);

            try {
                row.item = this.template(row.value);
            }
            catch (e) {
                (errors ??= []).push(e);
            }

            // Its own template disposed the slot, which released the rows that were in the list
            if (this.disposed) {
                for (let j = 0, m = live.length; j < m; j++) {
                    errors = release(live[j].item, errors);
                }

                return errors;
            }
        }

        if (live.length !== 0 || sorted) {
            try {
                this.place(nodes, head, nodes.length - tail, live, sorted);
            }
            catch (e) {
                (errors ??= []).push(e);
            }
        }

        return errors;
    }

    // Moves a row's nodes to right after 'previous'
    private move(row: Item, parent: ParentNode & Node, previous: Node, useMoveBefore: boolean) {
        let node: Node | null = row.head,
            ref = previous.nextSibling;

        if (ref === node) {
            return;
        }

        while (node) {
            let next: Node | null = node === row.tail ? null : node.nextSibling;

            if (useMoveBefore) {
                (parent as any).moveBefore(node, ref);
            }
            else {
                parent.insertBefore(node, ref);
            }

            node = next;
        }
    }

    // Gives the rows 'live' added to nodes[start, end) their items and puts every node there in order. With 'sorted' the
    // rows that were there before may be out of order as well; otherwise only the new ones have to go in.
    private place(nodes: (Item | Pending<T>)[], start: number, end: number, live: Pending<T>[], sorted: boolean) {
        let left = live.length,
            parent = this.anchor.parentNode;

        // New rows side by side, in the order they were built, are the fragment as it stands
        if (!sorted && parent !== null && parent !== this.fragment) {
            let at = nodes.indexOf(live[0], start),
                n = 0;

            while (n < left && live[n].item !== null && nodes[at + n] === live[n]) {
                n++;
            }

            if (n === left) {
                for (let i = 0; i < n; i++) {
                    nodes[at + i] = live[i].item!;
                }

                this.last(at - 1).after(this.fragment);

                return;
            }

            // A few among many: each goes in at its place, in list order, without reading the rows between them
            if (left <= FEW && live.every((row) => row.item !== null)) {
                let places = live.map((row) => nodes.indexOf(row, start)).sort((a, b) => a - b);

                for (let i = 0; i < left; i++) {
                    let place = places[i],
                        row = (nodes[place] as Pending<T>).item!;

                    nodes[place] = row;
                    this.move(row, parent, this.last(place - 1), false);
                }

                return;
            }
        }

        let fresh = sorted ? new Uint8Array(end - start) : null,
            orders: number[] = [],
            to = start;

        for (let i = start; i < end; i++) {
            let row = nodes[i];

            if (row instanceof Pending) {
                left--;

                // Its template threw: the row is left out
                if (row.item === null) {
                    continue;
                }

                if (fresh !== null) {
                    fresh[to - start] = 1;
                }
                else if (parent !== null) {
                    this.move(row.item, parent, this.last(to - 1), false);
                }

                nodes[to++] = row.item;
            }
            else {
                if (fresh !== null) {
                    orders.push(row.order);
                }
                // Nothing left to put in, and no row left out for the rest to close up on
                else if (left === 0 && to === i) {
                    return;
                }

                nodes[to++] = row;
            }
        }

        if (to !== end) {
            nodes.splice(to, end - to);
        }

        if (fresh === null || parent === null) {
            return;
        }

        let keep = new Uint8Array(orders.length),
            useMoveBefore = parent.isConnected && 'moveBefore' in parent;

        lis(orders, keep);

        for (let i = start, k = 0; i < to; i++) {
            let isNew = fresh[i - start] === 1;

            if (isNew || keep[k++] === 0) {
                this.move(nodes[i] as Item, parent, this.last(i - 1), useMoveBefore && !isNew);
            }
        }
    }

    release() {
        this.dispose();
    }

    private rows() {
        let array = this.array,
            n = untracked(array).length,
            // oxlint-disable-next-line unicorn/no-new-array -- preallocated to its final length, every slot is written next
            nodes = new Array<Item>(n);

        for (let i = 0; i < n; i++) {
            nodes[i] = this.template(array[i]);
        }

        return nodes;
    }

    private sort(order: number[]) {
        let nodes = this.nodes,
            n = nodes.length;

        if (n !== order.length) {
            remove(nodes.splice(0));
            this.nodes = this.rows();
            this.anchor.after(this.fragment);
            return;
        }

        let unmoved = 0;

        while (unmoved < n && order[unmoved] === unmoved) {
            unmoved++;
        }

        // Every row is where it was
        if (unmoved === n) {
            return;
        }

        let end: Node | null = n > 0 ? nodes[n - 1].tail.nextSibling : null,
            keep = new Uint8Array(n),
            kept = lis(order, keep),
            parent = this.anchor.parentNode,
            // oxlint-disable-next-line unicorn/no-new-array -- preallocated to its final length, every slot is written next
            sorted = new Array(n) as Item[];

        for (let i = 0; i < n; i++) {
            sorted[i] = nodes[order[i]];
        }

        this.nodes = sorted;

        if (!parent || kept === n) {
            return;
        }

        let ref: Node | null = end,
            useMoveBefore = parent.isConnected && 'moveBefore' in parent;

        for (let i = n - 1; i >= 0; i--) {
            let group = sorted[i];

            if (keep[i]) {
                ref = group.head;
                continue;
            }

            let node: Node | null = group.tail;

            while (node) {
                let prev: Node | null = node === group.head ? null : node.previousSibling;

                if (useMoveBefore) {
                    (parent as any).moveBefore(node, ref);
                }
                else {
                    parent.insertBefore(node, ref);
                }

                ref = node;
                node = prev;
            }
        }
    }

    private splice(start: number, deleteCount: number, items: T[]) {
        let n = items.length,
            nodes = this.nodes;

        // As many rows in as out: each new row takes the place of one removed, and no other row moves
        if (n === deleteCount && n !== 0 && start >= 0 && start + n <= nodes.length) {
            remove(nodes.slice(start, start + n));

            for (let i = 0; i < n; i++) {
                nodes[start + i] = this.template(items[i]);
            }
        }
        else {
            // A shift can leave the rows after it where they are; a splice moves every one of them
            remove(start === 0 && deleteCount === 1 && nodes.length ? [nodes.shift()!] : nodes.splice(start, deleteCount));

            if (!n) {
                return;
            }

            // One row goes in where it belongs; several are appended, with the rows after them moved out and back
            if (n === 1) {
                nodes.splice(start, 0, this.template(items[0]));
            }
            else {
                let rest = nodes.splice(start);

                for (let i = 0; i < n; i++) {
                    nodes.push(this.template(items[i]));
                }

                for (let i = 0, m = rest.length; i < m; i++) {
                    nodes.push(rest[i]);
                }
            }
        }

        this.last(start - 1).after(this.fragment);
    }

    // The array's length, which runs ahead of the rendered rows only between a change and the pass that renders it
    get length() {
        return this.array.$length;
    }
}

Object.defineProperty(ArraySlot.prototype, ARRAY_SLOT, { value: true });


export { ArraySlot };
