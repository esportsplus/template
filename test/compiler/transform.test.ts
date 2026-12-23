import { describe, expect, it } from 'vitest';
import { languageService } from '@esportsplus/typescript/compiler';
import type { TransformContext } from '@esportsplus/typescript/compiler';
import { ENTRYPOINT, NAMESPACE } from '../../src/compiler/constants';

import transform from '../../src/compiler';
import { prepended, written } from './written';


const EMPTY = await languageService.parse(process.cwd() + '/empty.ts', '');


// Syntax only: no checker or program, which the compiler's analysis takes as optional
async function createContext(source: string) {
    let sourceFile = await languageService.parse(process.cwd() + '/test.ts', source);

    return { code: source, shared: new Map(), sourceFile } as TransformContext;
}


describe('compiler/transform', () => {
    describe('patterns', () => {
        // A file can reach html under any name, so no text prefilter may skip it
        it('has no text patterns', async () => {
            expect('patterns' in transform).toBe(false);
        });
    });

    describe('transform - no templates', () => {
        it('returns empty result for code without templates', async () => {
            let result = await transform.transform(await createContext('let x = 1;'));

            expect(result).toEqual({});
        });

        it('returns empty result for empty source', async () => {
            let result = await transform.transform(await createContext(''));

            expect(result).toEqual({});
        });

        it('returns empty result for non-html tagged template', async () => {
            let result = await transform.transform(await createContext('let x = css`div { color: red }`;'));

            expect(result).toEqual({});
        });
    });

    describe('transform - html templates', () => {
        it('returns imports/prepend/replacements for html template', async () => {
            let result = await transform.transform(await createContext("let x = html`<div>hello</div>`;"));

            expect(result.imports).toBeDefined();
            expect(result.imports!.length).toBeGreaterThan(0);
            expect(result.prepend).toBeDefined();
            expect(result.prepend!.length).toBeGreaterThan(0);
            expect(result.replacements).toBeDefined();
            expect(result.replacements!.length).toBeGreaterThan(0);
        });

        it('import references correct package', async () => {
            let result = await transform.transform(await createContext("let x = html`<div>hello</div>`;"));
            let imp = result.imports![0];

            expect(imp.namespace).toBe(NAMESPACE);
            expect(imp.remove).toContain(ENTRYPOINT);
        });

        it('prepend contains template factory definition', async () => {
            let result = await transform.transform(await createContext("let x = html`<div>hello</div>`;"));
            let hasTemplate = prepended(result).prepend.some(p => p.includes(NAMESPACE + '.template'));

            expect(hasTemplate).toBe(true);
        });

        it('replacement generates code for template', async () => {
            let result = await transform.transform(await createContext("let x = html`<div>hello</div>`;"));
            let sourceFile = EMPTY;
            let code = result.replacements![0].generate(sourceFile, written);

            expect(code).toMatch(/^template_\w+\(\)$/);
        });

        it('handles template with expression slot', async () => {
            let result = await transform.transform(await createContext("let x = html`<div>${value}</div>`;"));
            let sourceFile = EMPTY;
            let code = result.replacements![0].generate(sourceFile, written);

            expect(code).toContain(NAMESPACE + '.slot(');
            expect(code).toContain('value');
        });

        it('handles multiple templates in one file', async () => {
            let result = await transform.transform(await createContext(
                "let a = html`<div>first</div>`;\nlet b = html`<span>second</span>`;"
            ));

            expect(result.replacements!.length).toBe(2);
            expect(result.prepend!.length).toBe(2);
        });
    });

    describe('transform - html.reactive', () => {
        it('handles standalone html.reactive call', async () => {
            let result = await transform.transform(await createContext(
                "let x = html.reactive(items, (item) => html`<li>${item}</li>`);"
            ));

            expect(result.replacements).toBeDefined();
            expect(result.replacements!.length).toBeGreaterThan(0);
        });

        it('prepends template definitions from reactive call callbacks', async () => {
            let result = await transform.transform(await createContext(
                "let x = html.reactive(items, (item) => html`<li>${item}</li>`);"
            ));

            expect(result.prepend).toBeDefined();

            let hasTemplate = prepended(result).prepend.some(p => p.includes(NAMESPACE + '.template'));

            expect(hasTemplate).toBe(true);
        });

        it('generates ArraySlot in replacement for reactive call', async () => {
            let result = await transform.transform(await createContext(
                "let x = html.reactive(items, (item) => html`<li>${item}</li>`);"
            ));
            let sourceFile = EMPTY;
            let code = result.replacements![0].generate(sourceFile, written);

            expect(code).toContain(NAMESPACE + '.ArraySlot');
        });

        it('html.reactive inside html template is excluded from top-level calls', async () => {
            let result = await transform.transform(await createContext(
                "let x = html`<div>${html.reactive(items, (item) => html`<li>${item}</li>`)}</div>`;"
            ));

            // Inner reactive call is handled by codegen, not as a standalone top-level call
            expect(result.replacements).toBeDefined();
            expect(result.replacements!.length).toBeGreaterThan(0);
        });
    });

    describe('transform - mixed content', () => {
        it('handles both html templates and standalone reactive calls', async () => {
            let result = await transform.transform(await createContext(
                "let a = html`<div>static</div>`;\nlet b = html.reactive(items, (item) => html`<li>${item}</li>`);"
            ));

            // Both top-level rewrites, and the template nested in the call's callback, composed inside the call's
            expect(result.replacements).toBeDefined();
            expect(result.replacements!.length).toBe(3);
        });
    });
});
