import { onCleanup, owner, root } from '@esportsplus/reactivity';
import { own, release, throws, unowned, track as watch } from './slot/cleanup';
import type { Slot } from './slot/cleanup';
import render from './slot/render';
import { clone, EMPTY_FRAGMENT } from './utilities';


type Entry = {
    current: Implementation | null;
    exportId: string;
    fragment: DocumentFragment | null;
    instances: Set<Instance>;
    kind: 'callable' | 'eager' | 'factory';
    moduleId: string;
    pending: Implementation | null;
    wrapper: Implementation | null;
};

// Owned by whatever was building when the factory ran; 'dispose' releases the current implementation's content, which
// a remount swaps out while the instance lives on
type Instance = Slot & {
    dispose: VoidFunction | null;
    end: Comment;
    invocation: Invocation;
    start: Comment;
};

// An implementation, called with whatever its wrapper was
type Implementation = (this: unknown, ...args: unknown[]) => unknown;

type Invocation = {
    args: unknown[];
    thisArg: unknown;
};

// oxlint-disable-next-line typescript/no-unsafe-function-type -- public signature: any function, whatever its parameters
type Register = (moduleId: string, exportId: string, getImpl: () => Function) => Function;


let entries = new Map<string, Entry>(),
    pendingExports = new Map<string, Set<string>>();


const key = (moduleId: string, exportId: string): string => moduleId + '\u0000' + exportId;


// Releases the current implementation's content, then detaches its nodes while keeping the anchors
function clear(instance: Instance): void {
    let { dispose, end, start } = instance;

    instance.dispose = null;
    dispose?.();

    let node: ChildNode | null = start.nextSibling;

    while (node !== null && node !== end) {
        let next = node.nextSibling;

        node.remove();
        node = next;
    }
}

function entryFor(moduleId: string, exportId: string, kind: Entry['kind']): Entry {
    let k = key(moduleId, exportId),
        entry = entries.get(k);

    if (entry) {
        return entry;
    }

    entry = {
        current: null,
        exportId,
        fragment: null,
        instances: new Set(),
        kind,
        moduleId,
        pending: null,
        wrapper: null
    };

    entries.set(k, entry);

    return entry;
}

function track(moduleId: string, exportId: string): void {
    let set = pendingExports.get(moduleId);

    if (set === undefined) {
        set = new Set();
        pendingExports.set(moduleId, set);
    }

    set.add(exportId);
}

function build(entry: Entry, invocation: Invocation, impl: Implementation): DocumentFragment {
    let fragment = clone(EMPTY_FRAGMENT),
        start = document.createComment('hmr'),
        end = document.createComment('hmr'),
        // oxlint-disable-next-line sort-keys -- property creation order is runtime behaviour, left as written
        instance = {
            anchor: start,
            disposed: false,
            dispose: null,
            end,
            invocation,
            release: null,
            start,
            state: 0,
            within: owner()
        } as unknown as Instance,
        content = root((release) => {
            instance.release = release;

            // Disposing whatever owns the instance forgets it, so a later remount does not rebuild it
            onCleanup(() => {
                entry.instances.delete(instance);
                instance.dispose?.();
                instance.dispose = null;
            });

            return mount(instance, impl);
        });

    // Built with no owner running, no owner disposes the root: its release waits on the start anchor for the slot that
    // inserts it, as any slot's does
    unowned(start, () => throws(release(instance, null)));
    fragment.append(start, render(content), end);
    entry.instances.add(instance);
    watch(instance);

    return fragment;
}

function forward(source: Implementation, target: Implementation): void {
    for (let own of Reflect.ownKeys(source)) {
        if (own === 'length' || own === 'name' || own === 'prototype' || own === 'arguments' || own === 'caller') {
            continue;
        }

        let descriptor = Object.getOwnPropertyDescriptor(source, own);

        if (descriptor !== undefined && descriptor.configurable !== false) {
            try {
                Object.defineProperty(target, own, descriptor);
            }
            catch {
                // Non-configurable or otherwise unforwardable properties are ignored.
            }
        }
    }
}

// Gives the wrapper the implementation's arity, name and own properties
function mirror(wrapper: Implementation, impl: Implementation): void {
    for (let key of ['length', 'name'] as const) {
        try {
            Object.defineProperty(wrapper, key, {
                configurable: true,
                value: impl[key]
            });
        }
        catch {
            // Best-effort: some environments make a function's length or name read-only
        }
    }

    forward(impl, wrapper);
}

// Builds an implementation's content in a root of its own: owned by the instance's root while that is building, and
// released through 'dispose' when a remount replaces it
function mount(instance: Instance, impl: Implementation): unknown {
    return root((dispose) => {
        own(instance);
        instance.dispose = dispose;

        return Reflect.apply(impl, instance.invocation.thisArg, instance.invocation.args) as unknown;
    });
}

function register(kind: 'callable' | 'factory', moduleId: string, exportId: string, getImpl: () => Implementation): Implementation {
    let entry = entryFor(moduleId, exportId, kind),
        impl = getImpl();

    track(moduleId, exportId);

    if (entry.wrapper === null) {
        entry.current = impl;
        entry.wrapper = function (this: unknown, ...args: unknown[]) {
            let current = entry.current ?? entry.pending;

            if (current === null) {
                throw new Error(`@esportsplus/template: hmr ${kind} invoked while its module is being replaced`);
            }

            return kind === 'factory' ? build(entry, { args, thisArg: this }, current) : Reflect.apply(current, this, args) as unknown;
        };
    }
    else {
        entry.pending = impl;
    }

    mirror(entry.wrapper, impl);

    return entry.wrapper;
}

function remount(entry: Entry): void {
    let impl = entry.pending!;

    entry.pending = null;

    for (let instance of entry.instances) {
        clear(instance);
    }

    for (let instance of entry.instances) {
        let fragment = clone(EMPTY_FRAGMENT);

        fragment.append(render(mount(instance, impl)));
        instance.end.parentNode?.insertBefore(fragment, instance.end);
    }

    entry.current = impl;
}

function teardown(instance: Instance): void {
    clear(instance);
    instance.release();
    instance.disposed = true;
    instance.start.remove();
    instance.end.remove();
}


const accept = (moduleId: string): boolean => {
    let pending = pendingExports.get(moduleId);

    if (pending === undefined || pending.size === 0) {
        return false;
    }

    let live = new Set<string>();

    for (let entry of entries.values()) {
        if (entry.moduleId === moduleId) {
            live.add(entry.exportId);
        }
    }

    if (pending.size !== live.size) {
        return false;
    }

    for (let exportId of pending) {
        if (!live.has(exportId)) {
            return false;
        }
    }

    for (let entry of entries.values()) {
        if (entry.moduleId !== moduleId || entry.pending === null) {
            continue;
        }

        if (entry.kind === 'callable') {
            entry.current = entry.pending;
            entry.pending = null;
        }
        else {
            remount(entry);
        }
    }

    pendingExports.delete(moduleId);

    return true;
};

const callable: Register = (moduleId, exportId, getImpl) => register('callable', moduleId, exportId, getImpl as () => Implementation);

const dispose = (moduleId: string): void => {
    pendingExports.set(moduleId, new Set());

    for (let entry of entries.values()) {
        if (entry.moduleId === moduleId) {
            entry.current = null;
        }
    }
};

const eager = (moduleId: string, exportId: string, builder: () => unknown): DocumentFragment => {
    let entry = entryFor(moduleId, exportId, 'eager');

    track(moduleId, exportId);

    if (entry.fragment === null) {
        entry.current = builder;
        entry.fragment = build(entry, { args: [], thisArg: undefined }, builder);
    }
    else {
        entry.pending = builder;
    }

    return entry.fragment;
};

const factory: Register = (moduleId, exportId, getImpl) => register('factory', moduleId, exportId, getImpl as () => Implementation);

const prune = (moduleId: string): void => {
    // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: teardown removes entries while this loop runs
    for (let entry of [...entries.values()]) {
        if (entry.moduleId !== moduleId) {
            continue;
        }

        // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: teardown removes instances while this loop runs
        for (let instance of [...entry.instances]) {
            teardown(instance);
        }

        entry.instances.clear();
        entry.current = null;
        entry.pending = null;
        entry.fragment = null;
        entry.wrapper = null;
        entries.delete(key(entry.moduleId, entry.exportId));
    }

    pendingExports.delete(moduleId);
};

const revision = (moduleId: string): object => ({ moduleId });


export { accept, callable, dispose, eager, factory, prune, revision };
