import { describe, expect, it } from 'vitest';
import { ts } from '@esportsplus/typescript';
import { languageService } from '@esportsplus/typescript/compiler';
import { extractTemplateParts, findTemplateArtifacts } from '../../src/compiler/ts-parser';


async function createSourceFile(code: string): Promise<ts.SourceFile> {
    return await languageService.parse(process.cwd() + '/test.ts', code);
}


describe('compiler/ts-parser', () => {
    describe('findTemplateArtifacts - import identity (checker)', () => {
        async function artifacts(code: string) {
            let { checker, program, sourceFile } = await languageService.scratch(process.cwd() + '/identity.ts', code);

            return await findTemplateArtifacts(sourceFile, checker, program);
        }

        it('accepts every use of an unshadowed package import', async () => {
            let { calls, templates } = await artifacts([
                `import { html } from '@esportsplus/template';`,
                `declare let items: string[];`,
                `let a = html\`<a></a>\`;`,
                `let b = () => html\`<b></b>\`;`,
                `let c = html.reactive(items as any, (item: string) => html\`<i>\${item}</i>\`);`
            ].join('\n'));

            expect(templates.length).toBe(3);
            expect(calls.length).toBe(1);
        });

        it('skips a file without a site, and walks one that holds one', async () => {
            let body = 'const a = 1; let b = 0; b = a; declare const el: HTMLElement; el.remove();',
                imports = await artifacts(`import { x } from './x';\n${body}`),
                none = await artifacts(body),
                walked = await artifacts(`import { html } from '@esportsplus/template';\n${body}\nlet t = html\`<a></a>\`;`);

            expect([none.assigned.size, none.constants.size, none.removals.length]).toEqual([0, 0, 0]);
            expect([imports.assigned.size, imports.constants.size, imports.removals.length]).toEqual([0, 0, 0]);
            expect([walked.assigned.size, walked.constants.size, walked.removals.length, walked.templates.length]).toEqual([1, 2, 1, 1]);
        });

        it('returns the empty result for a module that imports but holds no site', async () => {
            let code = [
                    `import { effect } from '@esportsplus/reactivity';`,
                    `import { x } from './x';`,
                    `const a = 1; let b = 0; b = a;`,
                    `declare const el: HTMLElement;`,
                    `el.remove();`,
                    `effect(() => x);`
                ].join('\n'),
                empty = {
                    assigned: new Set(),
                    calls: [],
                    constants: new Set(),
                    dependencies: [],
                    escapes: [],
                    removals: [],
                    sites: new Set(),
                    templates: []
                };

            expect(await artifacts(code)).toEqual(empty);
            expect(await findTemplateArtifacts(await createSourceFile(code))).toEqual(empty);
        });

        it('rejects a template tagged by a parameter that shadows the import', async () => {
            let { templates } = await artifacts([
                `import { html } from '@esportsplus/template';`,
                `let a = html\`<a></a>\`;`,
                `function other(html: (strings: TemplateStringsArray) => string) { return html\`<b></b>\`; }`
            ].join('\n'));

            expect(templates.map(t => t.literals[0])).toEqual(['<a></a>']);
        });

        it('rejects a template tagged by a local const that shadows the import', async () => {
            let { templates } = await artifacts([
                `import { html } from '@esportsplus/template';`,
                `let a = html\`<a></a>\`;`,
                `{ const html = (strings: TemplateStringsArray) => strings[0]; html\`<b></b>\`; }`
            ].join('\n'));

            expect(templates.map(t => t.literals[0])).toEqual(['<a></a>']);
        });

        it('rejects html imported from another package', async () => {
            let { templates } = await artifacts([
                `import { html } from 'lit';`,
                `let a = html\`<a></a>\`;`
            ].join('\n'));

            expect(templates.length).toBe(0);
        });

        it('accepts templates and calls through an aliased import', async () => {
            let { calls, templates } = await artifacts([
                `import { html as h } from '@esportsplus/template';`,
                `declare let items: string[];`,
                `let a = h\`<a></a>\`;`,
                `let c = h.reactive(items as any, (item: string) => h\`<i>\${item}</i>\`);`
            ].join('\n'));

            expect(templates.length).toBe(2);
            expect(calls.map(call => call.entrypoint)).toEqual(['reactive']);
        });

        it('accepts templates and calls through a namespace import', async () => {
            let { calls, templates } = await artifacts([
                `import * as t from '@esportsplus/template';`,
                `declare let items: string[];`,
                `let a = t.html\`<a></a>\`;`,
                `let c = t.html.virtual(items as any, (item: string) => t.html\`<i>\${item}</i>\`);`
            ].join('\n'));

            expect(templates.length).toBe(2);
            expect(calls.map(call => call.entrypoint)).toEqual(['virtual']);
        });

        it('rejects a parameter that shadows an alias', async () => {
            let { templates } = await artifacts([
                `import { html as h } from '@esportsplus/template';`,
                `let a = h\`<a></a>\`;`,
                `function other(h: (strings: TemplateStringsArray) => string) { return h\`<b></b>\`; }`
            ].join('\n'));

            expect(templates.map(t => t.literals[0])).toEqual(['<a></a>']);
        });

        it('ignores a different export imported under an alias', async () => {
            let { templates } = await artifacts([
                `import { svg as h } from '@esportsplus/template';`,
                `let a = h\`<a></a>\`;`
            ].join('\n'));

            expect(templates.length).toBe(0);
        });

        it('ignores a different export imported under the name html', async () => {
            let { templates } = await artifacts([
                `import { svg as html } from '@esportsplus/template';`,
                `let a = html\`<a></a>\`;`
            ].join('\n'));

            expect(templates.length).toBe(0);
        });

        it('treats a type position as neither a site nor an escape', async () => {
            let { escapes, templates } = await artifacts([
                `import { html } from '@esportsplus/template';`,
                `type Tag = typeof html;`,
                `let a = html\`<a></a>\`;`
            ].join('\n'));

            expect(templates.length).toBe(1);
            expect(escapes).toEqual([]);
        });

        it('follows a const alias and a destructured namespace member', async () => {
            let { escapes, templates } = await artifacts([
                `import { html } from '@esportsplus/template';`,
                `import * as t from '@esportsplus/template';`,
                `const h = html;`,
                `const { html: d } = t;`,
                `let a = h\`<a></a>\`;`,
                `let b = d\`<b></b>\`;`
            ].join('\n'));

            expect(templates.map(t => t.literals[0]).sort()).toEqual(['<a></a>', '<b></b>']);
            expect(escapes).toEqual([]);
        });

        it('reports every use that cannot be compiled', async () => {
            let { escapes } = await artifacts([
                `import { html } from '@esportsplus/template';`,
                `declare function take(value: unknown): void;`,
                `let h = html;`,
                `take(html);`,
                `let o = { html };`,
                `let r = html.reactive;`,
                `const { virtual } = html;`
            ].join('\n'));

            // The shorthand `{ html }` reports its property, whose text is `html`
            expect(escapes.map(node => node.parent!.getText()).sort()).toEqual([
                'h = html',
                'html',
                'html.reactive',
                'take(html)',
                '{ virtual } = html'
            ]);
        });
    });

    describe('extractTemplateParts', () => {
        it('NoSubstitutionTemplateLiteral → single literal, empty expressions', async () => {
            let sourceFile = await createSourceFile('let x = `hello world`;');
            let statement = sourceFile.statements[0] as ts.VariableStatement,
                declaration = statement.declarationList.declarations[0],
                template = declaration.initializer! as ts.NoSubstitutionTemplateLiteral;
            let result = extractTemplateParts(template);

            expect(result.literals).toEqual(['hello world']);
            expect(result.expressions).toEqual([]);
        });

        it('TemplateExpression → correct literals + expressions', async () => {
            let sourceFile = await createSourceFile('let x = `a${1}b${2}c`;');
            let statement = sourceFile.statements[0] as ts.VariableStatement,
                declaration = statement.declarationList.declarations[0],
                template = declaration.initializer! as ts.TemplateExpression;
            let result = extractTemplateParts(template);

            expect(result.literals).toEqual(['a', 'b', 'c']);
            expect(result.expressions.length).toBe(2);
        });
    });

    describe('(await findTemplateArtifacts()).templates', () => {
        it('single html`` call → returns 1 TemplateInfo with correct literals/expressions', async () => {
            let source = `import { html } from '@esportsplus/template';\nlet x = html\`<div>\${value}</div>\`;`;
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(1);
            expect(templates[0].literals).toEqual(['<div>', '</div>']);
            expect(templates[0].expressions.length).toBe(1);
            expect(templates[0].depth).toBe(0);
        });

        it('template with no expressions → single literal, no expressions', async () => {
            let source = `import { html } from '@esportsplus/template';\nlet x = html\`<div>hello</div>\`;`;
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(1);
            expect(templates[0].literals).toEqual(['<div>hello</div>']);
            expect(templates[0].expressions).toEqual([]);
        });

        it('no html import → still matched by tag name (no checker)', async () => {
            let source = `let x = html\`<div>hello</div>\`;`;
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(1);
        });

        it('no html tagged templates at all → returns empty array', async () => {
            let source = `let x = 'hello';`;
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(0);
        });

        it('multiple html`` calls in same file → all found', async () => {
            let source = [
                `import { html } from '@esportsplus/template';`,
                `let a = html\`<div>one</div>\`;`,
                `let b = html\`<span>two</span>\`;`,
                `let c = html\`<p>\${x}</p>\`;`
            ].join('\n');
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(3);
        });

        it('html`` inside function body → found correctly', async () => {
            let source = [
                `import { html } from '@esportsplus/template';`,
                `function render() {`,
                `    return html\`<div>\${value}</div>\`;`,
                `}`
            ].join('\n');
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(1);
            expect(templates[0].depth).toBe(1);
            expect(templates[0].expressions.length).toBe(1);
        });

        it('nested html`` → returns both with correct depths', async () => {
            let source = [
                `import { html } from '@esportsplus/template';`,
                `let outer = html\`<div>\${() => html\`<span>inner</span>\`}</div>\`;`
            ].join('\n');
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(2);
            expect(templates[0].depth).toBeGreaterThanOrEqual(templates[1].depth);
        });

        it('depth ordering: deepest first, then by position ascending', async () => {
            let source = [
                `import { html } from '@esportsplus/template';`,
                `let a = html\`<div>\${() => html\`<span>deep1</span>\`}</div>\`;`,
                `let b = html\`<p>shallow</p>\`;`
            ].join('\n');
            let sourceFile = await createSourceFile(source);
            let templates = (await findTemplateArtifacts(sourceFile)).templates;

            expect(templates.length).toBe(3);
            expect(templates[0].depth).toBeGreaterThan(templates[1].depth);

            let sameDepthtemplates = templates.filter(t => t.depth === 0);

            for (let i = 1, n = sameDepthtemplates.length; i < n; i++) {
                expect(sameDepthtemplates[i].start).toBeGreaterThan(sameDepthtemplates[i - 1].start);
            }
        });
    });

    describe('(await findTemplateArtifacts()).calls', () => {
        it('html.reactive() → returns ReactiveCallInfo with entrypoint and call node', async () => {
            let source = [
                `import { html } from '@esportsplus/template';`,
                `let x = html.reactive(items, (item) => html\`<li>\${item}</li>\`);`
            ].join('\n');
            let sourceFile = await createSourceFile(source);
            let calls = (await findTemplateArtifacts(sourceFile)).calls;

            expect(calls.length).toBe(1);
            expect(calls[0].entrypoint).toBe('reactive');
            expect(calls[0].node.arguments.length).toBe(2);
            expect(calls[0].start).toBeLessThan(calls[0].end);
        });

        it('no reactive calls → empty array', async () => {
            let source = `import { html } from '@esportsplus/template';\nlet x = html\`<div>hello</div>\`;`;
            let sourceFile = await createSourceFile(source);
            let calls = (await findTemplateArtifacts(sourceFile)).calls;

            expect(calls.length).toBe(0);
        });
    });
});
