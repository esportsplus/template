import { describe, expect, it } from 'vitest';
import { languageService } from '@esportsplus/typescript/compiler';
import { generateCode, resolve, rewriteExpression } from '../../src/compiler/codegen';
import { NAMESPACE } from '../../src/compiler/constants';
import { findTemplateArtifacts } from '../../src/compiler/ts-parser';
import { prepended, written } from './written';


const EMPTY = await languageService.parse(process.cwd() + '/empty.ts', '');


async function codegen(source: string) {
    let sourceFile = await languageService.parse(process.cwd() + '/test.ts', source),
        artifacts = await findTemplateArtifacts(sourceFile);

    return { result: prepended(await generateCode(artifacts, sourceFile)), sourceFile, templates: artifacts.templates };
}

// Runs codegen with a real checker so await fold() can resolve const identifiers to their literal types
async function codegenWithProgram(source: string) {
    let { checker, sourceFile } = await languageService.scratch(process.cwd() + '/test.ts', source),
        artifacts = await findTemplateArtifacts(sourceFile);

    return prepended(await generateCode(artifacts, sourceFile, checker));
}


describe('compiler/codegen', () => {
    describe('generateCode - static templates', () => {
        it('returns empty result for no templates', async () => {
            let { result } = await codegen('let x = 1;');

            expect(result.prepend).toHaveLength(0);
            expect(result.replacements).toHaveLength(0);
            expect(result.templates.size).toBe(0);
        });

        it('returns the empty result for a module with nothing to lower, with and without a checker', async () => {
            let source = [
                    `import { read, signal } from '@esportsplus/reactivity';`,
                    `const count = signal(0);`,
                    `let el = document.createElement('div');`,
                    `export const same = () => read(count) === 1;`,
                    `el.remove();`
                ].join('\n'),
                { result } = await codegen(source),
                checked = await codegenWithProgram(source);

            expect(result).toEqual({ nested: [], prepend: [], replacements: [], selectorFired: false, templates: new Map() });
            expect(checked).toEqual({ nested: [], prepend: [], replacements: [], selectorFired: false, templates: new Map() });
        });

        it('generates template factory for static template', async () => {
            let { result } = await codegen(`let x = html\`<div>hello</div>\`;`);

            expect(result.templates.size).toBe(1);
            expect(result.prepend).toHaveLength(1);
            // One root element: the factory clones the element itself
            expect(result.prepend[0]).toContain(`${NAMESPACE}.template(\`<div>hello\`, true)`);
            expect(result.replacements).toHaveLength(1);

            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain('()');
        });

        it('generates walker for static template with no slots', async () => {
            let { result } = await codegen(`let x = html\`<div>hello</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(/^[a-zA-Z_$][\w$]*\(\)$/);
        });
    });

    describe('generateCode - primitive node bindings', () => {
        it('generates text for template literals', async () => {
            let result = await codegenWithProgram("let a = 'a', b = 'b'; let x = html`<div>${`${a}-${b}`}</div>`;"),
                code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.text(`);
            expect(code).not.toContain(`${NAMESPACE}.slot(`);
        });
    });

    describe('generateCode - node slots', () => {
        it('generates slot binding for node expression', async () => {
            let { result } = await codegen(`let x = html\`<div>\${value}</div>\`;`);

            expect(result.replacements).toHaveLength(1);

            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.slot(`);
            expect(code).toContain('value');
            expect(code).toContain('return');
        });

        it('generates EffectSlot for arrow function expression', async () => {
            let { result } = await codegen(`let x = html\`<div>\${() => count}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.EffectSlot`);
        });

        it('inlines a string literal node into the template (no runtime text call)', async () => {
            let { result } = await codegen(`let x = html\`<div>\${"hello"}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain(`${NAMESPACE}.text(`);
            expect(result.prepend[0]).toContain('hello');
            expect(code).toMatch(/^[a-zA-Z_$][\w$]*\(\)$/);
        });

        it('generates appendChild for nested html template in sole-child slot', async () => {
            let { result } = await codegen(`let x = html\`<div>\${html\`<span>nested</span>\`}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain('appendChild');
            expect(code).not.toContain('insertBefore');
        });

        it('generates insertBefore for nested html template in mid-position slot', async () => {
            let { result } = await codegen(`let x = html\`<div>\${html\`<span>nested</span>\`} tail</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain('insertBefore');
        });

        it('generates multiple node bindings', async () => {
            let { result } = await codegen(`let x = html\`<div>\${a}</div><span>\${b}</span>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain('a');
            expect(code).toContain('b');
        });
    });

    describe('generateCode - attribute slots', () => {
        it('generates setProperty for attribute binding', async () => {
            let { result } = await codegen(`let x = html\`<div id=\${value}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperty(`);
            expect(code).toContain("'id'");
            expect(code).toContain('value');
        });

        it('generates setClass for class binding', async () => {
            let { result } = await codegen(`let x = html\`<div class=\${cls}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setClass(`);
            expect(code).toContain('["", cls]');
        });

        it('generates setStyle for style binding', async () => {
            let { result } = await codegen(`let x = html\`<div style=\${sty}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setStyle(`);
            expect(code).toContain('["", sty]');
        });

        it('merges every class part of an element into one call with its static tokens first', async () => {
            let { result } = await codegen(`let x = html\`<div class="a b \${one} c-\${two} \${() => three}" style="color: red; \${sty}">text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code.match(/setClass\(/g)).toHaveLength(1);
            expect(code.match(/setStyle\(/g)).toHaveLength(1);
            expect(code).toMatch(/, \["a b", one, \(element_\w+: \w+\.Element\) => "c-" \+ part_\w+\([^\]]+\), \(\) => three\]\);/);
            expect(code).toMatch(/, \["color: red", \(element_\w+: \w+\.Element\) => " " \+ part_\w+\([^\]]+\)\]\);/);
            expect(result.prepend[0]).not.toContain('class');
            expect(result.prepend[0]).not.toContain('style');
        });

        it('keeps a static class in the clone when nothing else writes the list', async () => {
            let { result } = await codegen(`let x = html\`<div class="a b" id=\${id}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain('setClass(');
            expect(result.prepend[0]).toContain('class="a b"');
        });

        it('moves a static class into the class call when a spread may write the list', async () => {
            let { result } = await codegen(`let x = html\`<div class="a b" \${attrs}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperties(`);
            expect(code).toContain(`${NAMESPACE}.setClass(`);
            expect(code).toContain('["a b"]');
            expect(result.prepend[0]).not.toContain('class');
        });
    });

    describe('generateCode - element paths', () => {
        it('declares an ancestor two slot paths part at once, and walks from it', async () => {
            let { result } = await codegen('let x = html`<div><section><ul><li><a>${a}</a><b>${b}</b><i class=${c}></i></li></ul></section><p>${d}</p><p>${e}</p></div>`;');
            let code = result.replacements[0].generate(EMPTY, written),
                root = /let (\w+) =/.exec(code)![1],
                declarations = code.slice(code.indexOf('let '), code.indexOf(';')).split(',\n').slice(1);

            // Only the first declaration walks from the root; every other starts at a declared element
            expect(declarations.filter(line => line.includes(root))).toHaveLength(1);
            expect(code.split(`${root}.first`)).toHaveLength(2);
            expect(declarations).toHaveLength(6);
        });

        it('declares no ancestor a single path walks through alone', async () => {
            let { result } = await codegen('let x = html`<div><section><ul><li>${a}</li></ul></section></div>`;');
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code.slice(code.indexOf('let '), code.indexOf(';')).split(',\n')).toHaveLength(2);
        });
    });

    describe('generateCode - event attributes', () => {
        it('routes plain events at build time with no options argument', async () => {
            let { result } = await codegen(`let x = html\`<div onclick=\${handler} onfocus=\${focus}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.delegate\\(\\w+, 'click', handler\\);`));
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.direct\\(\\w+, 'focus', focus\\);`));
            expect(result.prepend).toHaveLength(1);
        });

        it.each([
            ['onclick', 'delegate', 'click'],
            ['onClick', 'delegate', 'click'],
            ['onkeydown', 'delegate', 'keydown'],
            ['ontouchstart', 'delegate', 'touchstart'],
            ['onwheel', 'delegate', 'wheel'],
            ['ondomcontentloaded', 'delegate', 'domcontentloaded'],
            ['onDOMContentLoaded', 'delegate', 'domcontentloaded'],
            ['oncustom', 'delegate', 'custom'],
            ['onwiggle', 'delegate', 'wiggle'],
            ['ondocked', 'delegate', 'docked'],
            ['onfocus', 'direct', 'focus'],
            ['onscroll', 'direct', 'scroll'],
            ['onsubmit', 'direct', 'submit'],
            ['oncancel', 'direct', 'cancel'],
            ['onmouseenter', 'direct', 'mouseenter'],
            ['ondocumentkeydown', 'ondocument', 'keydown'],
            ['onDocumentKeyDown', 'ondocument', 'keydown'],
            ['ondocumentfocus', 'ondocument', 'focus'],
            ['onwindowresize', 'onwindow', 'resize'],
            ['onWindowScroll', 'onwindow', 'scroll']
        ])('emits %s as %s(element, %s, handler) in a template and an expanded spread', async (key, route, event) => {
            for (let source of [`<div ${key}=\${handler}>text</div>`, `<div \${{ ${key}: handler }}>text</div>`]) {
                let { result } = await codegen(`let x = html\`${source}\`;`),
                    code = result.replacements[0].generate(EMPTY, written);

                expect(code).toMatch(new RegExp(`${NAMESPACE}\\.${route}\\(\\w+, '${event}', handler\\);`));
                expect(result.prepend).toHaveLength(1);
            }
        });

        it('hoists one { once: true } constant shared by every once binding', async () => {
            let { result } = await codegen(`let x = html\`<div onceclick=\${a} oncefocus=\${b} oncedocumentkeydown=\${c} oncewindowresize=\${d}>text</div><p \${{ onceClick: e }}></p>\`;`);
            let code = result.replacements[0].generate(EMPTY, written),
                hoisted = result.prepend.filter(line => line.endsWith('= { once: true };'));

            expect(hoisted).toHaveLength(1);

            let id = hoisted[0].slice('const '.length, hoisted[0].indexOf(' ='));

            expect(code).toContain(`${NAMESPACE}.delegate(`);
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.delegate\\(\\w+, 'click', a, ${id}\\);`));
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.direct\\(\\w+, 'focus', b, ${id}\\);`));
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.ondocument\\(\\w+, 'keydown', c, ${id}\\);`));
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.onwindow\\(\\w+, 'resize', d, ${id}\\);`));
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.delegate\\(\\w+, 'click', e, ${id}\\);`));
            expect(code).not.toContain('{ once: true }');
        });

        it('shares the hoisted { once: true } constant across templates in a file', async () => {
            let { result } = await codegen(`let x = html\`<div onceclick=\${a}></div>\`, y = html\`<span oncewindowresize=\${b}></span>\`;`);

            expect(result.prepend.filter(line => line.endsWith('= { once: true };'))).toHaveLength(1);
        });

        it('binds document and window keys on their host, tied to the element', async () => {
            let { result } = await codegen(`let x = html\`<div ondocumentkeydown=\${a} onwindowresize=\${b}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.ondocument\\(\\w+, 'keydown', a\\);`));
            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.onwindow\\(\\w+, 'resize', b\\);`));
            expect(code).not.toContain('document);');
            expect(code).not.toContain('window);');
        });

        it('emits only routed event calls, never a runtime-routed one', async () => {
            let { result } = await codegen(`let x = html\`<div onclick=\${a} onfocus=\${b} ondocumentkeydown=\${c} onwindowresize=\${d} \${{ onceinput: e }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain(`${NAMESPACE}.runtime(`);
            expect(code.match(new RegExp(`${NAMESPACE}\\.(delegate|direct|ondocument|onwindow)\\(`, 'g'))).toHaveLength(5);
        });

        it('rejects an on key, in a template and a spread, pointing to onconnect', async () => {
            await expect(codegen(`let x = html\`<div on=\${a}></div>\`;`)).rejects.toThrow(`@esportsplus/template: 'on' is not an attribute; bind listeners through onconnect's second argument`);
            await expect(codegen(`let x = html\`<div \${{ on: a }}></div>\`;`)).rejects.toThrow(`'on' is not an attribute`);
        });

        it.each([
            ['onconnect', 'onconnect'],
            ['onConnect', 'onconnect'],
            ['ondisconnect', 'ondisconnect'],
            ['onfirstpaint', 'onfirstpaint'],
            ['ontick', 'ontick']
        ])('emits %s as a %s hook call, in a template and a spread', async (key, hook) => {
            for (let source of [`<div ${key}=\${handler}>text</div>`, `<div \${{ ${key}: handler }}>text</div>`]) {
                let { result } = await codegen(`let x = html\`${source}\`;`);

                expect(result.replacements[0].generate(EMPTY, written)).toMatch(new RegExp(`${NAMESPACE}\\.${hook}\\(\\w+, handler\\);`));
            }
        });

        it('leaves a non-function spread to setProperties, whose runtime() routes its keys', async () => {
            let { result } = await codegen(`let x = html\`<div \${attributes}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(new RegExp(`${NAMESPACE}\\.setProperties\\(\\w+, attributes\\);`));
        });

        it('generates lifecycle call for onconnect', async () => {
            let { result } = await codegen(`let x = html\`<div onconnect=\${handler}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.onconnect(`);
        });

        it('generates lifecycle call for onfirstpaint', async () => {
            let { result } = await codegen(`let x = html\`<div onfirstpaint=\${handler}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.onfirstpaint(`);
        });

        it.each(['onactivetouchmove', 'onceactivewheel'])('rejects %s', async name => {
            await expect(codegen(`let x = html\`<div ${name}=\${handler}>text</div>\`;`)).rejects.toThrow(`'${name}' is not an event attribute`);
            await expect(codegen(`let x = html\`<div \${{ ${name}: handler }}>text</div>\`;`)).rejects.toThrow(`'${name}' is not an event attribute`);
        });

        it('registers lifecycle hooks of nested templates and descendants before their ancestors', async () => {
            let { result } = await codegen(`let x = html\`<div onconnect=\${outer}><span onconnect=\${inner}></span>\${html\`<em onconnect=\${nested}></em>\`}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code.indexOf(', nested)')).toBeGreaterThan(-1);
            expect(code.indexOf(', nested)')).toBeLessThan(code.indexOf(', inner)'));
            expect(code.indexOf(', inner)')).toBeLessThan(code.indexOf(', outer)'));
        });

        it('treats a bare spread after an event attribute as its own binding, not the event handler', async () => {
            // Whitespace between markers collapses upstream, so `onanimationend=${h} ${rest}` reaches
            // the parser as two abutting markers. The spread must emit setProperties — it must not
            // inherit the preceding event name and compile to a second delegate('animationend', rest).
            let { result } = await codegen(`let x = html\`<div onanimationend=\${handler} \${rest}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);
            let delegates = code.match(new RegExp(`${NAMESPACE}\\.delegate\\(`, 'g')) || [];

            expect(delegates).toHaveLength(1);
            expect(code).toContain(`${NAMESPACE}.setProperties(`);
            expect(code).toContain('rest');
        });
    });

    describe('generateCode - delegated handlers', () => {
        it('passes an array expression through untouched', async () => {
            let { result } = await codegen(`let x = html\`<div onclick=\${[fn, data]}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.delegate(`);
            expect(code).toContain("'click', [fn, data])");
        });

        it('emits 3-argument delegate for plain function handler', async () => {
            let { result } = await codegen(`let x = html\`<div onclick=\${handler}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain("'click', handler)");
        });
    });

    describe('generateCode - nested templates', () => {
        it('generates nested template with own factory', async () => {
            let { result } = await codegen(`let x = html\`<div>\${html\`<span>inner</span>\`}</div>\`;`);

            expect(result.templates.size).toBe(2);
            expect(result.prepend).toHaveLength(2);
        });

        it('rewrites nested html`` in expressions', async () => {
            let { result } = await codegen(`let x = html\`<div>\${condition ? html\`<span>a</span>\` : html\`<em>b</em>\`}</div>\`;`);

            expect(result.templates.size).toBe(3);
            expect(result.prepend).toHaveLength(3);
        });
    });

    describe('generateCode - html.reactive()', () => {
        it('generates ArraySlot for reactive call in node slot', async () => {
            let { result } = await codegen(`let x = html\`<div>\${html.reactive(items, (item) => html\`<span>\${item}</span>\`)}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.ArraySlot`);
        });
    });

    describe('generateCode - sole-child ArraySlot', () => {
        it('emits the flagged construction for a sole-child reactive binding', async () => {
            let { result } = await codegen(`let x = html\`<table><tbody>\${html.reactive(items, (i) => html\`<tr>\${i}</tr>\`)}</tbody></table>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.ArraySlot`);
            expect(code).toContain(', true).fragment');
        });

        it('emits today\'s unflagged form when a text sibling precedes the binding', async () => {
            let { result } = await codegen(`let x = html\`<div>x\${html.reactive(items, (i) => html\`<span>\${i}</span>\`)}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.ArraySlot`);
            expect(code).not.toContain(', true)');
        });

        it('emits today\'s unflagged form when a sibling element precedes the binding', async () => {
            let { result } = await codegen(`let x = html\`<div><br>\${html.reactive(items, (i) => html\`<span>\${i}</span>\`)}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.ArraySlot`);
            expect(code).not.toContain(', true)');
        });

        it('emits today\'s unflagged form when a sibling element follows the binding', async () => {
            let { result } = await codegen(`let x = html\`<div>\${html.reactive(items, (i) => html\`<span>\${i}</span>\`)}<br></div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.ArraySlot`);
            expect(code).not.toContain(', true)');
        });
    });

    describe('generateCode - mixed slots', () => {
        it('handles attribute + node slots on same element', async () => {
            let { result } = await codegen(`let x = html\`<div class=\${cls}>\${content}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setClass(`);
            expect(code).toContain(`${NAMESPACE}.slot(`);
        });

        it('handles multiple attribute slots on same element', async () => {
            let { result } = await codegen(`let x = html\`<div id=\${id} class=\${cls}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperty(`);
            expect(code).toContain(`${NAMESPACE}.setClass(`);
        });
    });

    describe('generateCode - template deduplication', () => {
        it('deduplicates identical template literals', async () => {
            let { result } = await codegen(`let a = html\`<div>same</div>\`; let b = html\`<div>same</div>\`;`);

            expect(result.templates.size).toBe(1);
            expect(result.prepend).toHaveLength(1);
            expect(result.replacements).toHaveLength(2);
        });

        it('creates separate templates for different HTML', async () => {
            let { result } = await codegen(`let a = html\`<div>one</div>\`; let b = html\`<span>two</span>\`;`);

            expect(result.templates.size).toBe(2);
            expect(result.prepend).toHaveLength(2);
        });
    });

    describe('generateCode - expression type detection', () => {
        it('generates EffectSlot for function expression node', async () => {
            let { result } = await codegen(`let x = html\`<div>\${function() { return 1; }}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.EffectSlot`);
        });

        it('generates slot() for unknown identifier', async () => {
            let { result } = await codegen(`let x = html\`<div>\${someVar}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.slot(`);
        });

        it('inlines a numeric literal node into the template (no runtime text call)', async () => {
            let { result } = await codegen(`let x = html\`<div>\${42}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain(`${NAMESPACE}.text(`);
            expect(result.prepend[0]).toContain('42');
        });
    });

    describe('rewriteExpression', () => {
        it('rewrites nested html template in expression', async () => {
            let source = `let x = html\`<div>\${html\`<span>inner</span>\`}</div>\`;`,
                sourceFile = await languageService.parse(process.cwd() + '/test.ts', source),
                { sites, templates } = await findTemplateArtifacts(sourceFile);

            let ctx = {
                singles: new Set<string>(),
                sites,
                sourceFile,
                templates: new Map<string, string>()
            };

            let expr = templates[0].expressions[0],
                rewritten = resolve(ctx, rewriteExpression(ctx, expr), written);

            expect(rewritten).not.toContain('html`');
        });

        it('prints plain expression as-is', async () => {
            let source = `let x = html\`<div>\${value}</div>\`;`,
                sourceFile = await languageService.parse(process.cwd() + '/test.ts', source),
                { sites, templates } = await findTemplateArtifacts(sourceFile);

            let ctx = {
                singles: new Set<string>(),
                sites,
                sourceFile,
                templates: new Map<string, string>()
            };

            let expr = templates[0].expressions[0],
                rewritten = resolve(ctx, rewriteExpression(ctx, expr), written);

            expect(rewritten).toBe('value');
        });
    });

    describe('generateCode - spread attribute slots (object literal expansion)', () => {
        it('expands plain object literal into individual bindings', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ id: 'test', class: 'foo' }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperty(`);
            expect(code).toContain("'id'");
            expect(code).toContain(`${NAMESPACE}.setClass(`);
            expect(code).toContain(`["", 'foo']`);
        });

        it('falls back to setProperties for object with spread assignment', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ ...base, id: 'test' }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperties(`);
        });

        it('expands shorthand property assignment', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ className }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperty(`);
            expect(code).toContain("'className'");
            expect(code).toContain('className');
        });

        it('falls back to setProperties for non-object expression', async () => {
            let { result } = await codegen(`let x = html\`<div \${props}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperties(`);
        });

        it('expands object with string literal property name', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ 'data-value': val }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperty(`);
            expect(code).toContain("'data-value'");
        });

        it('expands object with style property into setStyle', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ style: sty }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setStyle(`);
            expect(code).toContain('["", sty]');
        });

        it('expands object with event handler into delegate', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ onclick: handler }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.delegate(`);
            expect(code).toContain("'click', handler);");
        });

        it('falls back to setProperties for computed property name', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ [key]: val }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperties(`);
        });

        it('falls back to setProperties for accessors and numeric keys instead of dropping them', async () => {
            let { result } = await codegen(`let x = html\`<div \${{ get title() { return v; }, id: v, 1: v }}>text</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setProperties(`);
            expect(code).toContain('get title()');
            expect(code).not.toContain(`${NAMESPACE}.setProperty(`);
        });

        it('method declaration in object literal throws on print (EmitHint.Expression limitation)', async () => {
            // MethodDeclaration is not an Expression node, so EmitHint.Expression printing throws
            await expect(codegen(`let x = html\`<div \${{ onclick() { return true; } }}>text</div>\`;`)).rejects.toThrow();
        });
    });

    describe('generateCode - marker elision (sole/last-child slots)', () => {
        it('emits 3-arg EffectSlot (sole flag) for sole-child function slot', async () => {
            let { result } = await codegen(`let x = html\`<div>\${() => count}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.EffectSlot`);
            expect(code).toMatch(/,\s*1\)/);
        });

        it('emits 3-arg slot() (sole flag) for sole-child unknown slot', async () => {
            let { result } = await codegen(`let x = html\`<div>\${value}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.slot(`);
            expect(code).toMatch(/,\s*1\)/);
        });

        it('emits appendChild for sole-child ArraySlot slot', async () => {
            let { result } = await codegen(`let x = html\`<div>\${html.reactive(items, (item) => html\`<span>\${item}</span>\`)}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain('appendChild');
            expect(code).toContain(`${NAMESPACE}.ArraySlot`);
            expect(code).not.toContain('insertBefore');
        });

        it('inlines a sole-child string literal into the template (no slot, no text call)', async () => {
            let { result } = await codegen(`let x = html\`<div>\${"hello"}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain('appendChild');
            expect(code).not.toContain(`${NAMESPACE}.text(`);
            expect(result.prepend[0]).toContain('hello');
        });

        it('emits 3-arg EffectSlot (append flag) for last-child slot after text', async () => {
            let { result } = await codegen(`let x = html\`<div>label \${() => count}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.EffectSlot`);
            expect(code).toMatch(/,\s*1\)/);
        });

        it('leaves mid-position slot in marker mode (2-arg, no flag)', async () => {
            let { result } = await codegen(`let x = html\`<div>\${value} tail</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.slot(`);
            expect(code).not.toContain('appendChild');
            expect(code).not.toMatch(/,\s*[12]\)/);
        });
    });

    describe('generateCode - arrow function body optimization', () => {
        it('generates a template call for parameterless arrow with static body', async () => {
            let { result } = await codegen(`let fn = () => html\`<div>static</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(/^\w+\(\)$/);
        });

        it('generates IIFE for arrow with slots', async () => {
            let { result } = await codegen(`let fn = () => html\`<div>\${value}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain('{');
            expect(code).toContain('return');
        });
    });

    describe('generateCode - literal text abutting an attribute slot', () => {
        it('binds a class token with its prefix', async () => {
            let { result } = await codegen(`let x = html\`<div class="button button--\${modifier}">x</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.setClass(`);
            expect(code).toMatch(/let (value_\w+): any = modifier;/);
            expect(code).toMatch(/\["button", \(element_\w+: \w+\.Element\) => "button--" \+ part_\w+\(typeof value_\w+ === 'function'/);
        });

        it('binds a property attribute with its prefix and suffix', async () => {
            let { result } = await codegen(`let x = html\`<a href="/users/\${id}/edit">x</a>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(/let value_\w+: any = id;/);
            expect(code).toMatch(/=> "\/users\/" \+ part_\w+\([^;]+\) \+ "\/edit"\);/);
        });

        it('emits one binding for several markers in one value', async () => {
            let { result } = await codegen(`let x = html\`<a href="/users/\${id}/edit/\${tab}">x</a>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(/let value_\w+: any = id, value_\w+: any = tab;/);
            expect(code).toMatch(/=> "\/users\/" \+ part_\w+\([^;]+\) \+ "\/edit\/" \+ part_\w+\([^;]+\)\);/);
            expect(code.match(/setProperty\(/g)).toHaveLength(1);
        });

        it('emits a binding per class token', async () => {
            let { result } = await codegen(`let x = html\`<div class="a-\${one} b-\${two}">x</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(/=> "a-" \+ part_/);
            expect(code).toMatch(/=> "b-" \+ part_/);
        });

        it('parenthesizes a concatenated expression so precedence holds', async () => {
            let { result } = await codegen(`let x = html\`<div class="tab-\${active ? "on" : "off"}">x</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toMatch(/let value_\w+: any = active \? "on" : "off";/);
        });

        it('leaves a slot owning the whole value unwrapped', async () => {
            let { result } = await codegen(`let x = html\`<div class="\${value}">x</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`["", value]`);
            expect(code).not.toContain(' + ');
        });

        it('never concatenates an event binding', async () => {
            let { result } = await codegen(`let x = html\`<button onclick="\${handler}">x</button>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain(' + ');
            expect(code).toContain(`'click'`);
        });
    });

    describe('generateCode - static inlining (fold)', () => {
        it('does not inline a literal containing an unsafe character', async () => {
            let { result } = await codegen(`let x = html\`<div>\${"a<b"}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).toContain(`${NAMESPACE}.text(`);
        });

        it('folds a literal attribute value into a static attribute (no list call emitted)', async () => {
            let { result } = await codegen(`let x = html\`<div class="static \${"foo"}">x</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain(`${NAMESPACE}.setClass(`);
            expect(result.prepend[0]).toContain('static foo');
        });

        it('inlines a const string identifier into the template (checker-resolved)', async () => {
            let result = await codegenWithProgram(`const greeting = "hello"; let x = html\`<div>\${greeting}</div>\`;`);
            let code = result.replacements[0].generate(EMPTY, written);

            expect(code).not.toContain(`${NAMESPACE}.text(`);
            expect(result.prepend[0]).toContain('hello');
        });
    });
});
