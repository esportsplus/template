import { afterEach, describe, expect, it } from 'vitest';
import { stripTypeScriptTypes } from 'node:module';
import { languageService } from '@esportsplus/typescript/compiler';
import { reactive, read, root, signal, write } from '@esportsplus/reactivity';
import * as runtime from '../../src';
import { generateCode } from '../../src/compiler/codegen';
import { findTemplateArtifacts } from '../../src/compiler/ts-parser';
import { NAMESPACE, TYPES } from '../../src/compiler/constants';
import parser from '../../src/compiler/parser';
import { prepended, written } from './written';


const tick = () => Promise.resolve();

// A compiled template's root element: the result itself for a single-root template, else its fragment's first child
const top = (node: any) => node.nodeType === 11 ? node.firstChild : node;

async function compile(source: string, args: Record<string, unknown> = {}, checked = true) {
    return run(await lower(source, checked), args);
}

// Lowers 'source' to the code run() evaluates, so a caller can evaluate it inside a reactive root
async function lower(source: string, checked = true) {
    let parsed = checked
            ? await languageService.scratch(process.cwd() + '/mixed-fixture.ts', source)
            : { checker: undefined, sourceFile: await languageService.parse(process.cwd() + '/mixed-fixture.ts', source) },
        { sourceFile, checker } = parsed,
        result = prepended(await generateCode(await findTemplateArtifacts(sourceFile), sourceFile, checker)),
        output = source;

    for (let replacement of [...result.replacements].sort((a, b) => b.node.getStart(sourceFile) - a.node.getStart(sourceFile))) {
        output = output.slice(0, replacement.node.getStart(sourceFile)) + replacement.generate(sourceFile, written) + output.slice(replacement.node.end);
    }

    output = result.prepend.join('\n') + '\n' + output;

    return { js: stripTypeScriptTypes(output), output, result };
}

function run({ js, output, result }: Awaited<ReturnType<typeof lower>>, args: Record<string, unknown> = {}) {
    return {
        output,
        result,
        // oxlint-disable-next-line typescript/no-implied-eval -- runs compiled output
        value: new Function(NAMESPACE, ...Object.keys(args), js + '\nreturn value;')(runtime, ...Object.values(args))
    };
}

afterEach(() => document.body.replaceChildren());

describe('compiled regressions', () => {
    it('lowers an html.reactive nested in another html.reactive callback exactly once', async () => {
        let a = reactive(['a', 'b']),
            c = reactive(['c']),
            rows = reactive([a, c]);

        let { output, value } = await compile(
            'let value = html`<table>${html.reactive(rows, (r) => html`<tr>${html.reactive(r, (c) => html`<td>${c}</td>`)}</tr>`)}</table>`;',
            { rows },
            false
        );

        expect(output).not.toContain('html.reactive');
        expect(top(value).textContent).toBe('abc');
    });

    it('lowers top-level nested html.reactive calls without overlapping replacements', async () => {
        let a = reactive(['a', 'b']),
            c = reactive(['c']),
            rows = reactive([a, c]);

        let { output, value } = await compile(
            'let value = html.reactive(rows, (r) => html.reactive(r, (c) => html`<i>${c}</i>`).fragment).fragment;',
            { rows },
            false
        );

        expect(output).not.toContain('html.reactive');
        expect(value.textContent).toBe('abc');
    });

    it('renders a conditional between two html.reactive calls', async () => {
        let a = reactive(['x', 'y']),
            b = reactive(['z']);

        let { output, value } = await compile(
            'let value = html`<ul>${flag ? html.reactive(a, (v) => html`<li>${v}</li>`) : html.reactive(b, (v) => html`<li>${v}</li>`)}</ul>`;',
            { a, b, flag: true },
            false
        );

        expect(output).not.toMatch(/ArraySlot\(flag/);
        expect(top(value).textContent).toBe('xy');
    });

    it('does not bake false into a static attribute', async () => {
        let { result, value } = await compile('let value = html`<input disabled=${false}>`;');

        expect([...result.templates.keys()].join('')).not.toContain('disabled');
        expect(top(value).disabled).toBe(false);
    });

    it('keeps nested arrow templates as block bodies inside a specialized template', async () => {
        let { output, value } = await compile(
            'const factory = (kind: "a" | "b", xs: string[]) => html`<ul class="${kind}">${xs.map((x) => html`<li>${x}</li>`)}</ul>`; let value = factory("a", ["1", "2"]);'
        );

        expect(output).toContain('xs.map((x) => {');
        expect(top(value).className).toBe('a');
        expect(top(value).textContent).toBe('12');
    });

    it('specializes a parameter whose name is also a property name', async () => {
        let { output, result, value } = await compile('const factory = (kind: "a" | "b", o: { kind: string }) => html`<div class="${o.kind} ${kind}"></div>`; let value = factory("b", { kind: "x" });');

        // The folded token is a compile-time static of the class call, so every variant clones one template
        expect(result.templates.size).toBe(1);
        expect(output).toContain(`${NAMESPACE}.setClass(`);
        expect(output).toContain('["a", o.kind]');
        expect(output).toContain('["b", o.kind]');
        expect([...top(value).classList].sort((a, b) => a.localeCompare(b))).toEqual(['b', 'x']);
    });

    it('keeps falsy folds out of whole attribute values', async () => {
        let { result, value } = await compile('const EMPTY = ""; const ZERO = 0; let value = html`<div hidden=${ZERO} title="${EMPTY}" data-a=${EMPTY}>${ZERO}${EMPTY}</div>`;');
        let html = [...result.templates.keys()].join('');

        expect(html).not.toContain('hidden');
        expect(html).not.toContain('title');
        expect(html).not.toContain('data-a');
        expect(html).toContain('>0');
        expect(top(value).hidden).toBe(false);
        expect(top(value).hasAttribute('data-a')).toBe(false);
        expect(top(value).textContent).toBe('0');
    });

    it('still folds falsy values into partial attribute values', async () => {
        let { result } = await compile('const ZERO = 0; let value = html`<div title="n${ZERO}"></div>`;');

        expect([...result.templates.keys()].join('')).toContain('title=n0');
    });

    it('rejects html.reactive with an options argument', async () => {
        await expect(compile('let value = html`<ul>${html.reactive(a, (v) => html`<li>${v}</li>`, {})}</ul>`;', {}, false))
            .rejects.toThrow('html.reactive() expects 2 arguments');
    });
});

describe('compiled mixed attribute values', () => {
    it('keeps neighboring class effects separate from a runtime base', async () => {
        let active = signal(false),
            { value: node } = await compile('let value = html`<div class="${base} ${() => active() && "--active"}"></div>`;', {
                active: () => read(active), base: 'checkbox checkbox--radio'
            });
        let element = top(node) as HTMLElement;
        document.body.append(node);
        expect(element.className.trim()).toBe('checkbox checkbox--radio');
        write(active, true); await tick();
        expect(element.classList.contains('--active')).toBe(true);
        write(active, false); await tick();
        expect(element.className.trim()).toBe('checkbox checkbox--radio');
        expect(document.body.firstChild).toBe(element);
    });

    it('preserves quoted spaces and concatenates numeric values as text', async () => {
        let { value } = await compile('let value = html`<div title="${first}  ${last}" data-pair="${first}${last}"></div>`;', { first: 1, last: 2 });
        expect(top(value).title).toBe('1  2');
        expect(top(value).getAttribute('data-pair')).toBe('12');
    });

    it('resolves callback identifiers in prefixed classes and styles reactively', async () => {
        let size = signal(12),
            { value } = await compile('let value = html`<div class="item-${getter}" style="width: ${getter}px" title="size ${getter}"></div>`;', { getter: () => read(size) });
        let element = top(value) as HTMLElement;
        expect(element.className).toBe('item-12');
        expect(element.style.width).toBe('12px');
        write(size, 24); await tick();
        expect(element.className).toBe('item-24');
        expect(element.style.width).toBe('24px');
        expect(element.title).toBe('size 24');
    });

    it('preserves whitespace in static quoted attributes', async () => {
        let { value } = await compile('let value = html`<div title="first  last" data-value="a\tb"></div>`;');
        expect(top(value).title).toBe('first  last');
        expect(top(value).getAttribute('data-value')).toBe('a\tb');
    });

    it.each([' ', '\t', '\n'])('separates class marker groups on %j', async whitespace => {
        let parsed = parser.parse(['<div class="', whitespace, '"></div>']);
        let slot = parsed.slots![0];
        if (slot.type !== TYPES.Attribute) throw new Error('Expected attribute');
        expect(slot.attributes.parts[0].group).not.toBe(slot.attributes.parts[1].group);
    });

    it('precompiles all factory class variants and keeps their effects live', async () => {
        let active = signal(false),
            source = [
                "const factory = (type: 'checkbox' | 'radio' | 'switch') => {",
                ' return function template() {',
                '  return html`<div class="${type === "radio" ? "checkbox checkbox--radio" : type} ${() => active() && "--active"}"></div>`;',
                ' };',
                '};',
                "let value = ['checkbox', 'radio', 'switch'].map(type => factory(type)());"
            ].join('\n'),
            { output, value } = await compile(source, { active: () => read(active) });
        for (let name of ['checkbox', 'checkbox checkbox--radio', 'switch']) {
            expect(output).toContain(`["${name}", `);
        }
        let elements = value.map((fragment: DocumentFragment) => top(fragment) as HTMLElement);
        expect(elements.map((el: HTMLElement) => el.className.trim())).toEqual(['checkbox', 'checkbox checkbox--radio', 'switch']);
        write(active, true); await tick();
        for (let element of elements) expect(element.classList.contains('--active')).toBe(true);
        write(active, false); await tick();
        expect(elements.map((el: HTMLElement) => el.className.trim())).toEqual(['checkbox', 'checkbox checkbox--radio', 'switch']);
    });

    it.each([true, false])('supports two independent class callbacks (checker: %s)', async checked => {
        let first = signal(false), second = signal(false), firstRuns = 0, secondRuns = 0;
        let { value } = await compile('let value = html`<div class="fixed ${one} ${two}"></div>`;', {
            one: () => { firstRuns++; return read(first) && 'one'; },
            two: () => { secondRuns++; return read(second) && 'two'; }
        }, checked);
        write(first, true); await tick();
        expect(top(value).className).toBe('fixed one');
        expect(firstRuns).toBe(2); expect(secondRuns).toBe(1);
        write(second, true); await tick();
        expect(top(value).classList.contains('two')).toBe(true);
        write(first, false); await tick();
        expect(top(value).className).toBe('fixed two');
    });

    it('captures factories once, passes the element, and disposes composed effects', async () => {
        let state = signal('a'), calls: string[] = [], element: HTMLElement | undefined, dispose = () => {};
        let lowered = await lower('let value = html`<div title="before ${make()} after ${suffix()}"></div>`;');

        let { value } = root(stop => {
            dispose = stop;
            return run(lowered, {
                make: () => { calls.push('make'); return (el: HTMLElement) => { element = el; calls.push('read'); return read(state); }; },
                suffix: () => { calls.push('suffix'); return '!'; }
            });
        });
        expect(calls).toEqual(['make', 'suffix', 'read']);
        expect(element).toBe(top(value));
        write(state, 'b'); await tick();
        expect(element!.title).toBe('before b after !');
        expect(calls).toEqual(['make', 'suffix', 'read', 'read']);
        dispose(); write(state, 'c'); await tick();
        expect(calls).toHaveLength(4);
    });

    it('normalizes absent callback fragments without losing zero or standalone arrays', async () => {
        let state = signal<unknown>(false),
            { value } = await compile('let value = html`<div title="[${getter}]" class="base ${classes}"></div>`;', {
                classes: ['one', () => 'two'], getter: () => read(state)
            });
        expect(top(value).title).toBe('[]');
        expect(top(value).className).toBe('base one two');
        for (let next of [null, undefined, 0]) {
            write(state, next); await tick();
            expect(top(value).title).toBe(next === 0 ? '[0]' : '[]');
        }
    });

    it('does not invoke event callbacks as interpolation getters', async () => {
        let calls = 0;
        let { value } = await compile('let value = html`<button class="${base} ${() => "ready"}" onclick=${handler}></button>`;', {
            base: 'button', handler: () => calls++
        });
        document.body.append(value);
        expect(calls).toBe(0);
        (document.body.firstChild as HTMLButtonElement).click();
        expect(calls).toBe(1);
    });

    it('keeps literal-returning effects as runtime callbacks while folding constants', async () => {
        let { value, output } = await compile('const base = "static"; let value = html`<div class="${base} ${() => "dynamic"}"></div>`;');
        expect(output).toContain('["static", () => "dynamic"]');
        expect(output).toContain('() => "dynamic"');
        expect(top(value).className).toBe('static dynamic');
    });

    it('retains generic behavior for unexpected runtime factory values', async () => {
        let { value } = await compile('const factory = (type: "checkbox" | "radio") => () => html`<div class="${type} ${() => "ready"}"></div>`; let value = factory(actual)();', { actual: 'other' });
        expect(top(value).className).toBe('other ready');
    });

    it.each([
        'type = "radio";',
        'const mutate = () => { type = "radio"; }; mutate();',
        '({ type } = { type: "radio" });',
        'for (type of ["radio"] as const) {}'
    ])('does not specialize a mutated parameter: %s', async mutation => {
        let { value, result } = await compile('const factory = (type: "checkbox" | "radio") => { ' + mutation + ' return () => html`<div class="${type} ${() => "ready"}"></div>`; }; let value = factory("checkbox")();');
        expect(result.templates.size).toBe(1);
        expect(top(value).className).toBe('radio ready');
    });

    it('caps finite variant expansion', async () => {
        let types = Array.from({ length: 17 }, (_, index) => JSON.stringify('t' + index)).join(' | ');
        let { value, result } = await compile('const factory = (type: ' + types + ') => () => html`<div class="${type} ${() => "ready"}"></div>`; let value = factory("t0")();');
        expect(result.templates.size).toBe(1);
        expect(top(value).className).toBe('t0 ready');
    });

    it('does not eliminate getter reads because their return type is a literal', async () => {
        let { value } = await compile('let calls = 0; const data = { get value(): "a" { calls++; return "a"; } }; let node = html`<div title="${data.value}"></div>`; let value = { node, calls };');
        expect(value.calls).toBe(1);
        expect(top(value.node).title).toBe('a');
    });

    it('does not freeze mutable literal-typed values', async () => {
        let { value } = await compile('let type = "a" as "a" | "b"; const render = () => html`<div class="${type} ${() => "ready"}"></div>`; type = "b"; let value = render();');
        expect(top(value).className).toBe('b ready');
    });

    it('keeps specialization caches isolated across nested factory templates', async () => {
        let { output, value } = await compile('const factory = (type: "checkbox" | "radio") => () => html`<section>${html`<div class="${type} ${() => "ready"}"></div>`}</section>`; let value = [factory("checkbox")(), factory("radio")()];');
        expect(value.map((fragment: DocumentFragment) => fragment.querySelector('div')!.className)).toEqual(['checkbox ready', 'radio ready']);
        expect(output).toContain('["checkbox", () => "ready"]');
        expect(output).toContain('["radio", () => "ready"]');
    });

    it('specializes multiple immutable parameters without sharing the wrong clone', async () => {
        let { output, value } = await compile('const factory = (type: "a" | "b", size: 1 | 2) => () => html`<div class="${type + size} ${() => "ready"}"></div>`; let value = [factory("a", 1)(), factory("b", 2)()];');
        expect(value.map((fragment: DocumentFragment) => top(fragment).className)).toEqual(['a1 ready', 'b2 ready']);
        for (let name of ['a1', 'a2', 'b1', 'b2']) expect(output).toContain(`["${name}", `);
    });

    it('retains runtime calls even when their declared result is a literal', async () => {
        let { value } = await compile('let calls = 0; const get = (): "a" => { calls++; return actual; }; const type = get(); let node = html`<div class="${type} ${() => "ready"}"></div>`; let value = { node, calls };', { actual: 'runtime' });
        expect(value.calls).toBe(1);
        expect(top(value.node).className).toBe('runtime ready');
    });

    it('does not eliminate object-producing calls when reading literal-typed properties', async () => {
        let { value } = await compile('let calls = 0; const get = () => { calls++; return { type: "a" as const }; }; let node = html`<div title="${get().type}"></div>`; let value = { node, calls };');
        expect(value.calls).toBe(1);
        expect(top(value.node).title).toBe('a');
    });

    it('folds pure constant conditionals without folding the following callback', async () => {
        let { output, value } = await compile('const type = "radio"; let value = html`<div class="${type === "radio" ? "checkbox checkbox--radio" : type} ${() => "ready"}"></div>`;');
        expect(output).toContain('["checkbox checkbox--radio", () => "ready"]');
        expect(top(value).className).toBe('checkbox checkbox--radio ready');
    });
});

describe('compiled host bindings and unquoted attributes', () => {
    it.each([
        '<button ondocumentkeydown=${handler} aria-label=${label} data-state=${() => "ready"}></button>',
        '<button ondocumentkeydown="${handler}" aria-label=${label} data-state=${() => "ready"}></button>',
        '<button ${{ ondocumentkeydown: handler }} aria-label=${label} data-state=${() => "ready"}></button>',
        '<button ${properties} aria-label=${label} data-state=${() => "ready"}></button>'
    ])('registers and releases with its owner %s', async markup => {
        let lowered = await lower('let value = html`' + markup + '`;');

        let calls = 0,
            dispose = () => {},
            handler = () => { calls++; },
            { value, result } = root(stop => {
                dispose = stop;

                return run(lowered, { handler, label: 'Search', properties: { ondocumentkeydown: handler } });
            }),
            element = top(value) as runtime.Element;

        document.body.append(value);

        expect(calls).toBe(0);

        for (let html of result.templates.keys()) {
            expect(html).not.toContain('ondocumentkeydown');
            expect(html).not.toContain('aria-label=');
            expect(html).not.toContain('data-state=');
        }

        expect(element.getAttribute('aria-label')).toBe('Search');
        expect(element.getAttribute('data-state')).toBe('ready');

        document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));

        expect(calls).toBe(1);

        // Still in the document: only the owner's disposal can be what stops it
        dispose();
        document.dispatchEvent(new KeyboardEvent('keydown'));

        expect(calls).toBe(1);

        element.remove();
    });

    it.each([
        ['onceclick', 'delegate', "'click', handler, ONCE);"],
        ['oncefocus', 'direct', "'focus', handler, ONCE);"],
        ['oncedocumentkeydown', 'ondocument', "'keydown', handler, ONCE);"],
        ['oncewindowresize', 'onwindow', "'resize', handler, ONCE);"],
        ['onwindowresize', 'onwindow', "'resize', handler);"],
        ['onDocumentKeyDown', 'ondocument', "'keydown', handler);"],
        ['onDOMContentLoaded', 'delegate', "'domcontentloaded', handler);"]
    ])('compiles %s through %s', async (name, route, tail) => {
        let { output, result } = await compile('let value = html`<button ' + name + '=${handler}></button>`;', { handler: () => {} }),
            hoisted = result.prepend.find(line => line.endsWith('= { once: true };'));

        expect(hoisted === undefined).toBe(!tail.includes('ONCE'));
        expect(output).toContain(`${NAMESPACE}.${route}(`);
        expect(output).toContain(hoisted ? tail.replace('ONCE', hoisted.slice('const '.length, hoisted.indexOf(' ='))) : tail);
    });

    it('once bindings fire a single time and window bindings receive the owner', async () => {
        let lowered = await lower('let value = html`<button onceclick=${click} onwindowresize=${resize}></button>`;');

        let clicks = 0,
            dispose = () => {},
            resizes = 0,
            self: unknown = null,
            { value } = root(stop => {
                dispose = stop;

                return run(lowered, // oxlint-disable-next-line typescript/no-this-alias -- captures the receiver the runtime binds
                    { click: () => { clicks++; }, resize: function (this: unknown) { resizes++; self = this; } });
            }),
            element = top(value) as HTMLElement;

        document.body.append(value);
        element.click();
        element.click();
        window.dispatchEvent(new Event('resize'));

        expect(clicks).toBe(1);
        expect(self).toBe(element);

        dispose();
        window.dispatchEvent(new Event('resize'));

        expect(resizes).toBe(1);

        element.remove();
    });

    it('unquoted aria effects update without swallowing the next attribute', async () => {
        let lowered = await lower('let value = html`<button aria-label=${() => state()} type="button" data-static="kept"></button>`;');

        let dispose = () => {},
            state = signal('first'),
            { value } = root(stop => {
                dispose = stop;

                return run(lowered, { state: () => read(state) });
            }),
            element = top(value) as HTMLElement;

        expect(element.getAttribute('aria-label')).toBe('first');
        expect(element.getAttribute('type')).toBe('button');

        write(state, 'second');
        await tick();

        expect(element.getAttribute('aria-label')).toBe('second');
        expect(element.getAttribute('data-static')).toBe('kept');

        dispose();
    });
});
