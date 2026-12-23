import { afterEach, describe, expect, it } from 'vitest';
import { stripTypeScriptTypes } from 'node:module';
import { languageService } from '@esportsplus/typescript/compiler';
import { flush, reactive, read, signal, write } from '@esportsplus/reactivity';
import * as runtime from '../../src';
import { generateCode } from '../../src/compiler/codegen';
import { NAMESPACE } from '../../src/compiler/constants';
import { findTemplateArtifacts } from '../../src/compiler/ts-parser';
import { prepended, written } from './written';


// Lowers 'source' with a checker for folding and specialization, then runs it; 'value' is what it returns
async function compile(source: string, args: Record<string, unknown> = {}) {
    let { checker, sourceFile } = await languageService.scratch(process.cwd() + '/emission-fixture.ts', source),
        result = prepended(await generateCode(await findTemplateArtifacts(sourceFile), sourceFile, checker)),
        output = source;

    for (let replacement of [...result.replacements].sort((a, b) => b.node.getStart(sourceFile) - a.node.getStart(sourceFile))) {
        output = output.slice(0, replacement.node.getStart(sourceFile)) + replacement.generate(sourceFile, written) + output.slice(replacement.node.end);
    }

    output = result.prepend.join('\n') + '\n' + output;

    return {
        output,
        result,
        // oxlint-disable-next-line typescript/no-implied-eval -- runs compiled output
        value: new Function(NAMESPACE, ...Object.keys(args), stripTypeScriptTypes(output) + '\nreturn value;')(runtime, ...Object.values(args))
    };
}

function mount(node: Node) {
    let host = document.createElement('div');

    host.append(node);
    document.body.append(host);

    return host;
}


afterEach(() => document.body.replaceChildren());


describe('compiler emission', () => {
    describe('a string or number that is all its element holds', () => {
        const view = (type: string) => `const view = (label: ${type}) => html\`<p>\${label}</p>\`; let value = view;`;

        it.each([['string', "'a'"], ['number', '1'], ["'a' | 'b' | 3", "'a'"]])('writes a %s as the text of its element', async (type) => {
            let { output } = await compile(view(type));

            expect(output).toMatch(/\.textContent = label/);
            expect(output).not.toContain('.slot(');
        });

        it.each(['string | null', 'string | false', 'unknown', 'any', 'boolean', 'Node', 'string | (() => string)'])('leaves a %s to the runtime', async (type) => {
            expect((await compile(view(type))).output).toContain('.slot(');
        });

        it('keeps the slot where other content shares the element', async () => {
            expect((await compile('const view = (label: string) => html`<p><i></i>${label}</p>`; let value = view;')).output).toContain('.slot(');
        });

        it('proves both branches of a conditional', async () => {
            let source = (other: string) => `const view = (a: string, b: ${other}) => html\`<p>\${a ? a : b}</p>\`; let value = view;`;

            expect((await compile(source('number'))).output).toContain('.textContent = ');
            expect((await compile(source('Node'))).output).toContain('.slot(');
        });

        // Null and undefined stand for what an unchecked index hands over under a string's type
        it.each([[''], ['x'], [' '], ['<b>'], [0], [-0], [7.5], [NaN], [null], [undefined]])('shows %j as the runtime slot does', async (label) => {
            let typed = (await compile(view('string'))).value(label),
                untyped = (await compile(view('unknown'))).value(label);

            expect(typed.outerHTML).toBe(untyped.outerHTML);
            expect(typed.childNodes.length).toBe(untyped.childNodes.length);
        });
    });

    // Text is only written straight to an element for a value fixed when the template renders; whatever a function returns
    // can change kind from one run to the next
    describe('an effect whose branches show text or nodes', () => {
        const STEPS = [0, 1, 0, 2, 1, 3, 0, 4, 2, 5, 1, 1, 0, 0, 5, 4, 3, 2],
            SHOWN = ['loading', '<b>one</b>', '<i>a</i><i>b</i>', '', '7', '<u>x</u>y'];

        const BRANCHES = `() => {
            let k = read(step);
            if (k === 0) { return 'loading'; }
            if (k === 1) { return html\`<b>\${'one'}</b>\`; }
            if (k === 2) { return ['a', 'b'].map((x) => html\`<i>\${x}</i>\`); }
            if (k === 3) { return null; }
            if (k === 4) { return 7; }
            return () => html\`<u>\${'x'}</u>y\`;
        }`;

        const content = (element: Element) => element.innerHTML.replace(/<!--.*?-->/g, '');

        it.each([
            ['alone in its element', '<p>${EFFECT}</p>', (x: string) => x],
            ['after other content', '<p><s></s>${EFFECT}</p>', (x: string) => '<s></s>' + x],
            ['between other content', '<p>${EFFECT}<s></s></p>', (x: string) => x + '<s></s>'],
            ['beside a fixed text', '<p><q>${label}</q>${EFFECT}</p>', (x: string) => '<q>fixed</q>' + x]
        ])('switches either way, any number of times: %s', async (_, template, shown) => {
            let step = signal(0),
                { output, value } = await compile(
                    `const view = (label: string) => html\`${template.replace('EFFECT', () => BRANCHES)}\`; let value = view('fixed');`,
                    { read, step }
                ),
                element = mount(value).querySelector('p')!;

            expect(output).toContain('.EffectSlot(');

            for (let k of STEPS) {
                write(step, k);
                flush();
                expect(content(element)).toBe(shown(SHOWN[k]));
            }
        });

        it('keeps an effect typed as returning only text an effect', async () => {
            let step = signal('a'),
                { output, value } = await compile('let value = html`<p>${(): string => read(step)}</p>`;', { read, step }),
                element = mount(value).querySelector('p')!;

            expect(output).toContain('.EffectSlot(');
            expect(output).not.toContain('.textContent = ');

            write(step, 'b');
            flush();
            expect(content(element)).toBe('b');
        });

        it('switches inside the rows of a list, before and after it is emptied', async () => {
            let items = reactive(['r', 's'] as string[]),
                step = signal(0),
                { value } = await compile(
                    `let value = html\`<ul>${'${'}html.reactive(items, (item: string) => html\`<li>${'${'}${BRANCHES}}</li>\`)}</ul>\`;`,
                    { items, read, step }
                ),
                element = mount(value).querySelector('ul')!,
                rows = (k: number, n: number) => ('<li>' + SHOWN[k] + '</li>').repeat(n);

            for (let k of STEPS) {
                write(step, k);
                flush();
                expect(content(element)).toBe(rows(k, 2));
            }

            items.splice(0, items.length);
            flush();
            expect(content(element)).toBe('');

            items.push('t', 'u', 'v');
            write(step, 0);
            flush();
            expect(content(element)).toBe(rows(0, 3));

            write(step, 1);
            flush();
            expect(content(element)).toBe(rows(1, 3));
        });
    });

    describe('scale', () => {
        // The declarations a template needs grow with its elements, not with the length of every path to them
        it('walks each shared ancestor of a template of 1000 slots once', async () => {
            let { output, value } = await compile('let value = html`<div>' + '<p title="${x}">${x}</p>'.repeat(1000) + '</div>`;', { x: 'v' });

            expect(value.querySelectorAll('p[title="v"]').length).toBe(1000);
            expect(value.textContent).toBe('v'.repeat(1000));
            expect(output.length).toBeLessThan(400000);
        });

        it('lowers calls and templates nested in each other once, at any depth and position', async () => {
            let { result } = await compile([
                'let value: unknown;',
                'const list = (a: any) => html.reactive(a, (b: any) => html`<i>${html.reactive(b, (c: any) => html`<b>${c}</b>`)}</i>`);',
                'const wrap = (a: any) => html`<ul>${html.reactive(a, (b: any) => html`<li>${b}</li>`)}</ul>`;',
                'const after = (a: any) => [html.reactive(a, (b: any) => html`<u>${b}</u>`), html`<s>${a}</s>`];'
            ].join('\n'));

            // list's outer call, wrap's template, after's call and its template
            expect(result.replacements).toHaveLength(4);
        });
    });

    describe('template text', () => {
        it('keeps a backslash in text', async () => {
            let { value } = await compile(String.raw`let value = html` + '`<code>C:\\\\temp</code>`;');

            expect(mount(value).textContent).toBe('C:\\temp');
        });

        it('keeps an escaped backtick', async () => {
            let { value } = await compile('let value = html`<code>\\`tick\\`</code>`;');

            expect(mount(value).textContent).toBe('`tick`');
        });

        it('keeps an escaped interpolation as text beside a real slot', async () => {
            let { value } = await compile('let value = html`<p>${label}</p><code>\\${not}</code>`;', { label: 'yes' });

            expect(mount(value).textContent).toBe('yes${not}');
        });

        it('keeps a backslash before a real slot', async () => {
            let { value } = await compile('let value = html`<p>\\\\${label}</p>`;', { label: 'x' });

            expect(mount(value).textContent).toBe('\\x');
        });

        it.each([
            ['a backslash', '`<p>C:\\\\temp</p>`', '<p>C:\\temp'],
            ['a backtick', '`<p>\\`x\\`</p>`', '<p>`x`'],
            ['an escaped interpolation', '`<p>\\${a}</p>`', '<p>${a}'],
            ['a carriage return', '`<p title="a\\rb">x</p>`', '<p title="a\rb">x'],
            ['a line break', '`<p title="a\nb">x</p>`', '<p title="a\nb">x']
        ])('emits template text holding %s as a literal that reads back unchanged', async (_label, template, html) => {
            let { result } = await compile('let value = html' + template + ';'),
                literal = /\.template\((`.*`)(?:, true)?\);$/s.exec(result.prepend[0])![1];

            // oxlint-disable-next-line typescript/no-implied-eval -- runs compiled output
            expect(new Function('return ' + literal)()).toBe(html);
        });

        it('keeps unicode escapes and quotes', async () => {
            let { value } = await compile('let value = html`<p title="a\'b">\\u00e9 "q" ${label}</p>`;', { label: 'x' });

            let host = mount(value);

            expect(host.textContent).toBe('é "q" x');
            expect(host.querySelector('p')!.title).toBe("a'b");
        });
    });

    describe('element paths', () => {
        it('binds three or more slots under a deep shared ancestor', async () => {
            let { value } = await compile(
                'let value = html`<div><section><ul><li><a>${a}</a><b>${b}</b><i class=${c}></i><em title=${d}></em></li></ul></section></div>`;',
                { a: 'A', b: 'B', c: 'C', d: 'D' }
            );

            let host = mount(value);

            expect(host.querySelector('a')!.textContent).toBe('A');
            expect(host.querySelector('b')!.textContent).toBe('B');
            expect(host.querySelector('i')!.className).toBe('C');
            expect(host.querySelector('em')!.title).toBe('D');
        });

        it('binds slots in sibling subtrees and at different depths', async () => {
            let { value } = await compile(
                'let value = html`<div><p><span>${a}</span><span>${b}</span></p><p><span>${c}</span></p>${d}<p title=${e}><b><i>${f}</i></b></p></div>`;',
                { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }
            );

            let host = mount(value);

            expect(host.textContent).toBe('12346');
            expect(host.querySelectorAll('p')[2].title).toBe('5');
        });

        it('binds an element slot and a node slot sharing a parent', async () => {
            let { value } = await compile('let value = html`<ul><li class=${a}>${b}</li><li>${c}</li></ul>`;', { a: 'x', b: 'y', c: 'z' });

            let host = mount(value);

            expect(host.querySelector('li')!.className).toBe('x');
            expect(host.textContent).toBe('yz');
        });
    });

    describe('templates in return position', () => {
        it('inside try/finally', async () => {
            let { value } = await compile([
                'let log: string[] = [];',
                'function view(label: string) {',
                '    try {',
                '        return html`<b>${label}</b>`;',
                '    }',
                '    finally {',
                "        log.push('finally');",
                '    }',
                '}',
                "let value = [view('a'), log];"
            ].join('\n'));

            expect(mount(value[0]).textContent).toBe('a');
            expect(value[1]).toEqual(['finally']);
        });

        it('inside a switch', async () => {
            let { value } = await compile([
                'function view(kind: string, label: string) {',
                '    switch (kind) {',
                "        case 'a':",
                '            return html`<i>${label}</i>`;',
                "        case 'b': {",
                '            return html`<u>${label}</u>`;',
                '        }',
                '        default:',
                '            return html`<s>${label}</s>`;',
                '    }',
                '}',
                "let value = [view('a', '1'), view('b', '2'), view('c', '3')];"
            ].join('\n'));

            expect(value.map((node: Node) => mount(node).innerHTML)).toEqual(['<i>1</i>', '<u>2</u>', '<s>3</s>']);
        });

        it('inside labelled loops', async () => {
            let { value } = await compile([
                'function view(rows: string[][]) {',
                '    outer: for (let row of rows) {',
                '        inner: for (let cell of row) {',
                "            if (cell === 'skip') {",
                '                continue outer;',
                '            }',
                "            if (cell === 'next') {",
                '                continue inner;',
                '            }',
                '            return html`<td>${cell}</td>`;',
                '        }',
                '    }',
                '    return html`<td>${"none"}</td>`;',
                '}',
                "let value = [view([['skip', 'x'], ['next', 'y']]), view([])];"
            ].join('\n'));

            expect(value.map((node: Node) => mount(node).textContent)).toEqual(['y', 'none']);
        });

        it('lowers a returned template to statements, braced where the return stood alone', async () => {
            let { output, value } = await compile([
                'function view(flag: boolean, label: string) {',
                '    if (flag) return html`<b>${label}</b>`;',
                '    else return html`<i>${label}</i>`;',
                '}',
                "let value = [view(true, 'a'), view(false, 'b')];"
            ].join('\n'));

            expect(output).not.toContain('(() => {');
            expect(value.map((node: Node) => mount(node).innerHTML)).toEqual(['<b>a</b>', '<i>b</i>']);
        });

        it('inside a callback nested in a template', async () => {
            let { output, value } = await compile([
                'function view(items: string[]) {',
                '    return html`<ul>${items.map((item) => { if (!item) { return html`<li>-</li>`; } return html`<li>${item}</li>`; })}</ul>`;',
                '}',
                "let value = view(['a', '', 'b']);"
            ].join('\n'));

            expect(output).not.toContain('(() => {');
            expect(mount(value).innerHTML).toBe('<ul><li>a</li><li>-</li><li>b</li></ul>');
        });

        it('awaiting inside the template of an async function', async () => {
            let { value } = await compile([
                'async function view(label: Promise<string>) {',
                '    return html`<b>${await label}</b>`;',
                '}',
                "let value = view(Promise.resolve('a'));"
            ].join('\n'));

            expect(mount(await value).innerHTML).toBe('<b>a</b>');
        });

        it('keeps a specialized return an expression', async () => {
            let { output, value } = await compile([
                "function view(type: 'a' | 'b', label: string) {",
                '    return html`<p class="${type}">${label}</p>`;',
                '}',
                "let value = view('b', 'x');"
            ].join('\n'));

            expect(output).toMatch(/return \(\(type as unknown\) === "a"/);
            expect(mount(value).innerHTML).toBe('<p class="b">x</p>');
        });

        it('as an arrow body and as an arrow block return', async () => {
            let { value } = await compile([
                'let a = (label: string) => html`<p>${label}</p>`,',
                '    b = (label: string) => { return html`<p>${label}</p>`; };',
                "let value = [a('x'), b('y')];"
            ].join('\n'));

            expect(value.map((node: Node) => mount(node).textContent)).toEqual(['x', 'y']);
        });
    });

    describe('module-scoped handlers', () => {
        it('hoists a handler that closes over nothing of the instance, and keeps one that does', async () => {
            let { output } = await compile([
                    'const log = (s: unknown) => calls.push(s);',
                    'function row(id: number) {',
                    '    return html`<li><a onclick=${() => log("static")}>a</a><b onclick=${() => log(id)}>b</b></li>`;',
                    '}',
                    'let value = [row(1), row(2)];'
                ].join('\n'), { calls: [] });

            expect(output).toMatch(/const handler_\w+ = \(\) => log\("static"\);/);
            expect(output).toContain(`'click', () => log(id)`);
        });

        it('keeps a handler whose shorthand property reads an instance local', async () => {
            let { output } = await compile([
                    'declare const emit: (value: unknown) => void;',
                    'const row = (data: string) => html`<div onclick=${() => emit({ data })}>t</div>`;',
                    "let value = row('x');"
                ].join('\n'));

            expect(output).not.toMatch(/const handler_\w+ =/);
            expect(output).toContain(`'click', () => emit({ data })`);
        });

        it('hoists a handler passing only a literal', async () => {
            let { output } = await compile([
                    'declare const emit: (value: unknown) => void;',
                    'const row = (data: string) => html`<div onclick=${() => emit(1)}>${data}</div>`;',
                    "let value = row('x');"
                ].join('\n'));

            expect(output).toMatch(/const handler_\w+ = \(\) => emit\(1\);/);
        });

        it('runs a hoisted handler for every instance, each disposing its own binding', async () => {
            let calls: string[] = [],
                { output, value } = await compile([
                    'declare const calls: string[];',
                    'function row(id: string) {',
                    '    return html`<li><a onclick=${(e: Event, dispose: VoidFunction) => { calls.push((e.currentTarget as HTMLElement).id); dispose(); }} id=${id}>a</a></li>`;',
                    '}',
                    "let value = [row('one'), row('two')];"
                ].join('\n'), { calls });

            expect(output).toMatch(/'click', handler_\w+\)/);

            let host = document.createElement('ul');

            document.body.append(host);
            host.append(...value);

            let [one, two] = [...host.querySelectorAll('a')];

            one.click();
            one.click();
            two.click();

            expect(calls).toEqual(['one', 'two']);
        });
    });

    describe('single-root templates', () => {
        it('evaluates to the root element, its bindings on the element itself', async () => {
            let { value } = await compile('let value = html`<p class="a ${() => "b"}" title=${t}>${label}</p>`;', { label: 'x', t: 'tip' });

            expect(value.nodeType).toBe(1);
            expect(value.className).toBe('a b');
            expect(value.title).toBe('tip');
            expect(value.textContent).toBe('x');
        });

        it('keeps a fragment for several roots', async () => {
            let { value } = await compile('let value = html`<p>${label}</p><b>y</b>`;', { label: 'x' });

            expect(value.nodeType).toBe(11);
            expect(mount(value).innerHTML).toBe('<p>x</p><b>y</b>');
        });

        it('renders array rows that are their own element', async () => {
            let items = reactive(['a', 'b']),
                { value } = await compile('let value = html`<ul>${html.reactive(items, (item) => html`<li class="row">${item}</li>`)}</ul>`;', { items });

            let host = mount(value);

            expect([...host.querySelectorAll('li.row')].map((li) => li.textContent)).toEqual(['a', 'b']);
            expect(host.querySelector('ul')!.children).toHaveLength(2);

            items.push('c');
            items.shift();
            await Promise.resolve();

            expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['b', 'c']);
        });
    });

    describe('interpolated attributes', () => {
        it('drops null and false parts and keeps 0', async () => {
            let { value } = await compile(
                'let value = html`<p title="a${n}b${f}c${z}d" data-x="${z}${n}${f}">x</p>`;',
                { f: false, n: null, z: 0 }
            );

            let p = mount(value).querySelector('p')!;

            expect(p.title).toBe('abc0d');
            expect(p.getAttribute('data-x')).toBe('0');
        });

        it('joins two numbers as text, never adding them', async () => {
            let { value } = await compile([
                'let a: number = 1, b: number = 2;',
                'let value = html`<p data-x="${a}${b}" title="${a} ${b}">x</p>`;'
            ].join('\n'));

            let p = mount(value).querySelector('p')!;

            expect(p.getAttribute('data-x')).toBe('12');
            expect(p.title).toBe('1 2');
        });

        it('joins strings and numbers with their literal text', async () => {
            let { value } = await compile([
                'function view(label: string, count: number) {',
                '    return html`<p title="${label}: ${count}" class="a ${label}-${count}">x</p>`;',
                '}',
                "let value = view('n', 0);"
            ].join('\n'));

            let p = mount(value).querySelector('p')!;

            expect(p.title).toBe('n: 0');
            expect(p.className).toBe('a n-0');
        });

        // joined: concatenated as is; stripped: null, undefined and false dropped once; reactive: a function of the element
        it.each([
            ['strings and numbers', 'label: string, count: number', 'joined'],
            ['literal and template literal types', "label: 'a' | 'b', count: 1 | 2 | `x${number}`", 'joined'],
            ['a nullable part', 'label: string | null, count: number', 'stripped'],
            ['a boolean part', 'label: string, count: boolean', 'stripped'],
            ['an unknown part', 'label: string, count: unknown', 'reactive'],
            ['a callback part', 'label: string, count: () => number', 'reactive']
        ])('joins %s with %s', async (_label, parameters, form) => {
            let { output } = await compile([
                    `function view(${parameters}) {`,
                    '    return html`<p title="${label}: ${count}">x</p>`;',
                    '}',
                    'let value = null;'
                ].join('\n'));

            expect(output.includes('"" + (label) + ": " + (count)')).toBe(form === 'joined');
            expect(/part_\w+\(/.test(output)).toBe(form !== 'joined');
            expect(/Element\) => /.test(output)).toBe(form === 'reactive');
            expect(output).not.toContain('interpolate');
        });

        it('keeps a callback part reactive', async () => {
            let count = signal(0),
                { value } = await compile('let value = html`<p title="n${() => read(count)}" data-x="${0}${() => read(count)}">x</p>`;', { count, read });

            let p = mount(value).querySelector('p')!;

            expect([p.title, p.getAttribute('data-x')]).toEqual(['n0', '00']);

            write(count, 2);
            await Promise.resolve();

            expect([p.title, p.getAttribute('data-x')]).toEqual(['n2', '02']);
        });
    });

    describe('specialization', () => {
        it('renders every variant, each folding a different subset of expressions', async () => {
            let { output, value } = await compile([
                "function view(type: 'a' | 'b', size: 1 | 2, label: string) {",
                '    return html`<p class="${type}" data-size="${size}" title="${type === \'a\' ? \'fixed\' : label}">${size === 1 ? \'one\' : label}</p>`;',
                '}',
                "let value = [view('a', 1, 'L'), view('a', 2, 'L'), view('b', 1, 'L'), view('b', 2, 'L')];"
            ].join('\n'));

            expect(output).toMatch(/\(type as unknown\) === "a"/);

            let rendered = value.map((node: Node) => {
                    let p = mount(node).querySelector('p')!;

                    return [p.className, p.dataset.size, p.title, p.textContent];
                });

            expect(rendered).toEqual([
                ['a', '1', 'fixed', 'one'],
                ['a', '2', 'fixed', 'L'],
                ['b', '1', 'L', 'one'],
                ['b', '2', 'L', 'L']
            ]);
        });

        it('falls back to the generic template for a value outside the union', async () => {
            let { value } = await compile([
                "function view(type: 'a' | 'b') {",
                '    return html`<p class="${type}">${type}</p>`;',
                '}',
                "let value = view('c' as 'a');"
            ].join('\n'));

            let p = mount(value).querySelector('p')!;

            expect([p.className, p.textContent]).toEqual(['c', 'c']);
        });
    });
});
