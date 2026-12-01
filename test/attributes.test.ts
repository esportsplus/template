import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, read, root, signal, write } from '@esportsplus/reactivity';
import { setClass, setList, setProperties, setProperty, setStyle } from '../src/attributes';
import { STORE } from '../src/constants';
import type { Element } from '../src/types';


describe('attributes', () => {
    let container: HTMLElement,
        element: HTMLElement & Record<symbol, unknown>;

    beforeEach(() => {
        container = document.createElement('div');
        element = document.createElement('div') as unknown as HTMLElement & Record<symbol, unknown>;
        container.appendChild(element);
        document.body.appendChild(container);
    });

    afterEach(() => {
        document.body.removeChild(container);
    });

    describe('setProperty', () => {
        it('sets string property', () => {
            setProperty(element as unknown as Element, 'id', 'test-id');

            expect(element.id).toBe('test-id');
        });

        it('sets numeric property as attribute', () => {
            setProperty(element as unknown as Element, 'data-count', 42);

            expect(element.getAttribute('data-count')).toBe('42');
        });

        it('sets boolean true property', () => {
            let input = document.createElement('input') as HTMLInputElement & Record<symbol, unknown>;

            setProperty(input as unknown as Element, 'disabled', true);

            expect(input.disabled).toBe(true);
        });

        it('removes attribute for null value', () => {
            element.setAttribute('data-test', 'value');
            setProperty(element as unknown as Element, 'data-test', null);

            expect(element.hasAttribute('data-test')).toBe(false);
        });

        it('removes attribute for false value', () => {
            element.setAttribute('data-test', 'value');
            setProperty(element as unknown as Element, 'data-test', false);

            expect(element.hasAttribute('data-test')).toBe(false);
        });

        it('removes attribute for empty string', () => {
            element.setAttribute('data-test', 'value');
            setProperty(element as unknown as Element, 'data-test', '');

            expect(element.hasAttribute('data-test')).toBe(false);
        });

        it('sets className for class property', () => {
            setProperty(element as unknown as Element, 'class', 'my-class');

            expect(element.className).toBe('my-class');
        });

        it('sets style attribute', () => {
            setProperty(element as unknown as Element, 'style', 'color: red');

            expect(element.style.cssText).toContain('color: red');
        });

        it('sets data-* attributes via setAttribute', () => {
            setProperty(element as unknown as Element, 'data-value', 'test');

            expect(element.getAttribute('data-value')).toBe('test');
        });

        it('handles SVG elements via ownerSVGElement check', () => {
            let rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect') as SVGRectElement;
            let svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg') as SVGSVGElement;

            svg.appendChild(rect);

            setProperty(rect as unknown as Element, 'width', '100');

            expect(rect.getAttribute('width')).toBe('100');
        });

        it('writes class on SVG elements through setAttribute', async () => {
            let circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle') as unknown as Element,
                s = signal('on'),
                svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg') as unknown as Element;

            svg.appendChild(circle);
            container.appendChild(svg);
            setList(circle, 'class', () => read(s));
            setList(svg, 'class', 'root');
            setProperty(svg, 'viewBox', '0 0 10 10');

            expect(circle.getAttribute('class')).toBe('on');
            expect(svg.getAttribute('class')).toBe('root');
            expect(svg.getAttribute('viewBox')).toBe('0 0 10 10');

            write(s, 'off');
            await Promise.resolve();

            expect(circle.getAttribute('class')).toBe('off');
        });
    });

    describe('setList', () => {
        it('applies class list from string', () => {
            setList(element as unknown as Element, 'class', 'foo bar baz');

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');
            expect(element.className).toContain('baz');
        });

        it('merges static and dynamic classes', () => {
            element.setAttribute('class', 'static');
            setList(element as unknown as Element, 'class', 'dynamic');

            expect(element.className).toBe('static dynamic');
        });

        it('applies style list from string', () => {
            setList(element as unknown as Element, 'style', 'color: red');

            expect(element.getAttribute('style')).toContain('color');
        });

        it('merges static and dynamic styles', () => {
            element.setAttribute('style', 'color: red');
            setList(element as unknown as Element, 'style', 'font-size: 14px');

            expect(element.style.cssText).toContain('color: red');
            expect(element.style.cssText).toContain('font-size: 14px');
        });

        it('seeds static class from an existing DOM attribute when no statics param is given', () => {
            element.setAttribute('class', 'static');
            setList(element as unknown as Element, 'class', 'dynamic');

            expect(element.className).toBe('static dynamic');
        });

        it('seeds static style from an existing DOM attribute when no statics param is given', () => {
            element.setAttribute('style', 'color: red');
            setList(element as unknown as Element, 'style', 'font-size: 14px');

            expect(element.style.cssText).toContain('color: red');
            expect(element.style.cssText).toContain('font-size: 14px');
        });

        it('trims the trailing semicolon of a serialised style seed', () => {
            let style = element.style,
                written: string[] = [];

            style.cssText = 'width: 10px';

            expect(element.getAttribute('style')).toBe('width: 10px;');

            Object.defineProperty(style, 'cssText', {
                configurable: true,
                set(value: string) {
                    written.push(value);
                }
            });
            setList(element as unknown as Element, 'style', 'color: red');

            expect(written).toEqual(['width: 10px;color: red']);
        });

        it('handles null value', () => {
            setList(element as unknown as Element, 'class', null);

            expect(element.className).toBe('');
        });

        it('handles false value', () => {
            setList(element as unknown as Element, 'class', false);

            expect(element.className).toBe('');
        });

        it('handles empty string value', () => {
            setList(element as unknown as Element, 'class', '');

            expect(element.className).toBe('');
        });

        it('handles array of values', () => {
            setList(element as unknown as Element, 'class', ['foo', 'bar', 'baz']);

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');
            expect(element.className).toContain('baz');
        });

        it('filters null/false/empty from array', () => {
            setList(element as unknown as Element, 'class', ['foo', null, 'bar', false, '', 'baz']);

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');
            expect(element.className).toContain('baz');
        });

        it('applies whitespace-padded class values', () => {
            setList(element as unknown as Element, 'class', '  foo   bar  ');

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');
        });

        it('handles style with semicolons', () => {
            setList(element as unknown as Element, 'style', 'color: red; font-size: 14px;');

            expect(element.getAttribute('style')).toContain('color: red');
            expect(element.getAttribute('style')).toContain('font-size: 14px');
        });
    });

    describe('setProperties', () => {
        it('sets multiple properties from object', () => {
            setProperties(element as unknown as Element, {
                'data-one': 'value1',
                'data-two': 'value2',
                id: 'my-id'
            });

            expect(element.id).toBe('my-id');
            expect(element.getAttribute('data-one')).toBe('value1');
            expect(element.getAttribute('data-two')).toBe('value2');
        });

        it('handles null properties object', () => {
            setProperties(element as unknown as Element, null);

            expect(element.attributes.length).toBe(0);
        });

        it('handles undefined properties object', () => {
            setProperties(element as unknown as Element, undefined);

            expect(element.attributes.length).toBe(0);
        });

        it('handles false properties object', () => {
            setProperties(element as unknown as Element, false);

            expect(element.attributes.length).toBe(0);
        });

        it('filters null property values', () => {
            setProperties(element as unknown as Element, {
                'data-keep': 'value',
                'data-skip': null as unknown as string
            });

            expect(element.getAttribute('data-keep')).toBe('value');
            expect(element.hasAttribute('data-skip')).toBe(false);
        });

        it('filters false property values', () => {
            setProperties(element as unknown as Element, {
                'data-keep': 'value',
                'data-skip': false as unknown as string
            });

            expect(element.getAttribute('data-keep')).toBe('value');
            expect(element.hasAttribute('data-skip')).toBe(false);
        });

        it('filters empty string property values', () => {
            setProperties(element as unknown as Element, {
                'data-keep': 'value',
                'data-skip': ''
            });

            expect(element.getAttribute('data-keep')).toBe('value');
            expect(element.hasAttribute('data-skip')).toBe(false);
        });

        it('handles class property via setList', () => {
            setProperties(element as unknown as Element, {
                class: 'foo bar'
            });

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');
        });

        it('handles style property via setList', () => {
            setProperties(element as unknown as Element, {
                style: 'color: red'
            });

            expect(element.getAttribute('style')).toContain('color: red');
        });

        it('handles array of properties objects', () => {
            setProperties(element as unknown as Element, [
                { 'data-one': 'value1' },
                { 'data-two': 'value2' }
            ]);

            expect(element.getAttribute('data-one')).toBe('value1');
            expect(element.getAttribute('data-two')).toBe('value2');
        });

        it('later properties override earlier ones in array', () => {
            setProperties(element as unknown as Element, [
                { id: 'first' },
                { id: 'second' }
            ]);

            expect(element.id).toBe('second');
        });

        it('handles nested arrays', () => {
            setProperties(element as unknown as Element, [
                [{ 'data-one': 'value1' }],
                { 'data-two': 'value2' }
            ] as unknown as Record<string, string>[]);

            expect(element.getAttribute('data-one')).toBe('value1');
            expect(element.getAttribute('data-two')).toBe('value2');
        });

    });

    describe('property off-transition (B1)', () => {
        it('resets checked from true to false through the IDL property', () => {
            let input = document.createElement('input') as HTMLInputElement & Record<symbol, unknown>;

            input.type = 'checkbox';

            setProperty(input as unknown as Element, 'checked', true);
            expect(input.checked).toBe(true);

            setProperty(input as unknown as Element, 'checked', false);
            expect(input.checked).toBe(false);
        });

        it('clears value from a string back to empty through the IDL property', () => {
            let input = document.createElement('input') as HTMLInputElement & Record<symbol, unknown>;

            setProperty(input as unknown as Element, 'value', 'abc');
            expect(input.value).toBe('abc');

            setProperty(input as unknown as Element, 'value', '');
            expect(input.value).toBe('');
        });

        it('resets disabled from true to false', () => {
            let input = document.createElement('input') as HTMLInputElement & Record<symbol, unknown>;

            setProperty(input as unknown as Element, 'disabled', true);
            expect(input.disabled).toBe(true);

            setProperty(input as unknown as Element, 'disabled', false);
            expect(input.disabled).toBe(false);
        });

        it('resets hidden from true to false', () => {
            setProperty(element as unknown as Element, 'hidden', true);
            expect(element.hidden).toBe(true);

            setProperty(element as unknown as Element, 'hidden', false);
            expect(element.hidden).toBe(false);
        });
    });

    describe('non-IDL attributes (B2)', () => {
        it('renders aria-label as an attribute', () => {
            setProperty(element as unknown as Element, 'aria-label', 'hi');

            expect(element.getAttribute('aria-label')).toBe('hi');
        });

        it('renders tabindex as an attribute', () => {
            setProperty(element as unknown as Element, 'tabindex', 3);

            expect(element.getAttribute('tabindex')).toBe('3');
        });

        it('renders for as an attribute', () => {
            let label = document.createElement('label') as unknown as HTMLElement & Record<symbol, unknown>;

            setProperty(label as unknown as Element, 'for', 'field');

            expect(label.getAttribute('for')).toBe('field');
        });

        it('renders a custom hyphenated attribute', () => {
            setProperty(element as unknown as Element, 'foo-bar', 'baz');

            expect(element.getAttribute('foo-bar')).toBe('baz');
        });

        it('still routes value through the IDL property', () => {
            let input = document.createElement('input') as HTMLInputElement & Record<symbol, unknown>;

            setProperty(input as unknown as Element, 'value', 'abc');

            expect(input.value).toBe('abc');
            expect(input.getAttribute('value')).toBe(null);
        });

        it('still routes checked through the IDL property', () => {
            let input = document.createElement('input') as HTMLInputElement & Record<symbol, unknown>;

            input.type = 'checkbox';

            setProperty(input as unknown as Element, 'checked', true);

            expect(input.checked).toBe(true);
            expect(input.getAttribute('checked')).toBe(null);
        });
    });

    describe('context collision (B12)', () => {
        it('applies a reactive attribute named "updating" without breaking batching', async () => {
            let s1 = signal('a'),
                s2 = signal('x');

            setProperty(element as unknown as Element, 'updating', () => read(s1));
            setProperty(element as unknown as Element, 'id', () => read(s2));

            expect(element.getAttribute('updating')).toBe('a');
            expect(element.id).toBe('x');

            write(s1, 'b');
            write(s2, 'y');

            await Promise.resolve();

            expect(element.getAttribute('updating')).toBe('b');
            expect(element.id).toBe('y');
        });
    });

    describe('reactive functions', () => {
        it('setProperty handles reactive function', async () => {
            let value = 'initial';

            setProperty(element as unknown as Element, 'id', () => value);

            expect(element.id).toBe('initial');
        });

        it('setList handles reactive function for class', async () => {
            let classes = 'foo bar';

            setList(element as unknown as Element, 'class', () => classes);

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');
        });

        it('setList handles reactive function for style', async () => {
            let style = 'color: red';

            setList(element as unknown as Element, 'style', () => style);

            expect(element.getAttribute('style')).toContain('color');
        });
    });

    describe('reactive updates', () => {
        it('applies a class change at the end of the task, before any frame', async () => {
            let frame = false,
                s = signal('foo');

            requestAnimationFrame(() => {
                frame = true;
            });
            setList(element as unknown as Element, 'class', () => read(s));
            write(s, 'bar');

            expect(element.className).toBe('foo');

            await Promise.resolve();

            expect(element.className).toBe('bar');
            expect(frame).toBe(false);
        });

        it('applies synchronously through reactivity flush()', () => {
            let s = signal('a');

            setList(element as unknown as Element, 'class', () => read(s));
            setProperty(element as unknown as Element, 'id', () => read(s));
            write(s, 'b');
            flush();

            expect(element.className).toBe('b');
            expect(element.id).toBe('b');
        });

        it('writes a binding once for every change made in one task', async () => {
            let a = signal('x'),
                b = signal('y'),
                writes = 0;

            setList(element as unknown as Element, 'class', () => `${read(a)} ${read(b)}`);

            let observer = new MutationObserver((records) => {
                writes += records.length;
            });

            observer.observe(element, { attributeFilter: ['class'], attributes: true });
            write(a, 'x2');
            write(b, 'y2');
            write(a, 'x3');

            await Promise.resolve();
            await new Promise((resolve) => setTimeout(resolve));

            expect([...element.classList].sort()).toEqual(['x3', 'y2']);
            expect(writes).toBe(1);

            observer.disconnect();
        });

        it('removes stale dynamic class values on reactive update', async () => {
            let s = signal('foo bar');

            setList(element as unknown as Element, 'class', () => read(s));

            expect(element.className).toContain('foo');
            expect(element.className).toContain('bar');

            write(s, 'foo baz');

            await Promise.resolve();

            expect(element.className).toContain('foo');
            expect(element.className).toContain('baz');
            expect(element.className).not.toContain('bar');
        });

        it('removes stale dynamic style values on reactive update', async () => {
            let s = signal('color: red; font-size: 14px');

            setList(element as unknown as Element, 'style', () => read(s));

            expect(element.getAttribute('style')).toContain('color: red');
            expect(element.getAttribute('style')).toContain('font-size: 14px');

            write(s, 'color: blue');

            await Promise.resolve();

            expect(element.getAttribute('style')).toContain('color: blue');
            expect(element.getAttribute('style')).not.toContain('font-size: 14px');
        });

        it('applies a property update at the end of the task', async () => {
            let s = signal('first');

            setProperty(element as unknown as Element, 'id', () => read(s));

            expect(element.id).toBe('first');

            write(s, 'second');

            await Promise.resolve();

            expect(element.id).toBe('second');
        });

        it('applies several property updates in one pass', async () => {
            let s1 = signal('a'),
                s2 = signal('x');

            setProperty(element as unknown as Element, 'id', () => read(s1));
            setProperty(element as unknown as Element, 'data-value', () => read(s2));

            expect(element.id).toBe('a');
            expect(element.getAttribute('data-value')).toBe('x');

            write(s1, 'b');
            write(s2, 'y');

            await Promise.resolve();

            expect(element.id).toBe('b');
            expect(element.getAttribute('data-value')).toBe('y');
        });

        it('clears class via reactive update to empty', async () => {
            let s = signal('foo bar');

            setList(element as unknown as Element, 'class', () => read(s));

            expect(element.className).toContain('foo');

            write(s, '');

            await Promise.resolve();

            expect(element.className).not.toContain('foo');
            expect(element.className).not.toContain('bar');
        });
    });

    describe('setClass and setStyle', () => {
        function writes(target: HTMLElement, name: string) {
            let records: string[] = [],
                observer = new MutationObserver((list) => {
                    for (let i = 0, n = list.length; i < n; i++) {
                        records.push(target.getAttribute(name) ?? '');
                    }
                });

            observer.observe(target, { attributeFilter: [name], attributes: true });

            return {
                records,
                [Symbol.dispose]: () => observer.disconnect()
            };
        }

        it('writes every part once at creation, the static seed first', async () => {
            using observed = writes(element, 'class');

            setClass(element as unknown as Element, ['a b', 'c', () => 'd', () => ['e', 'f'], null, false]);

            expect(element.className).toBe('a b c d e f');

            await new Promise((resolve) => setTimeout(resolve));

            expect(observed.records).toEqual(['a b c d e f']);
        });

        it('takes the static seed without reading the attribute', () => {
            element.setAttribute('class', 'ignored');
            setClass(element as unknown as Element, ['a', () => 'b']);

            expect(element.className).toBe('a b');
        });

        it('writes nothing when every part is empty', () => {
            setClass(element as unknown as Element, ['', null, undefined, false, '']);

            expect(element.hasAttribute('class')).toBe(false);
            expect(element[STORE]).toBeUndefined();
        });

        it('drops the tokens of a part that empties', async () => {
            let a = signal('x'),
                b = signal('y');

            setClass(element as unknown as Element, ['s', () => read(a), () => read(b)]);
            write(a, 'x2');
            await Promise.resolve();

            expect(element.className).toBe('s y x2');

            write(b, '');
            await Promise.resolve();

            expect(element.className).toBe('s x2');
        });

        it('reruns each function part on its own', async () => {
            let a = signal('x'),
                b = signal('y'),
                runs = { a: 0, b: 0 };

            setClass(element as unknown as Element, ['', () => { runs.a++; return read(a); }, () => { runs.b++; return read(b); }]);

            expect(runs).toEqual({ a: 1, b: 1 });

            write(a, 'x2');
            await Promise.resolve();

            expect(element.className).toBe('y x2');
            expect(runs).toEqual({ a: 2, b: 1 });

            write(b, 'y2');
            await Promise.resolve();

            expect(element.className).toBe('x2 y2');
            expect(runs).toEqual({ a: 2, b: 2 });
        });

        it('disposes the part effects with their owner', async () => {
            let a = signal('x'),
                b = signal('y'),
                dispose = () => {};

            root((stop) => {
                dispose = stop;
                setClass(element as unknown as Element, ['', () => read(a), () => read(b)]);
            });
            write(a, 'x2');
            await Promise.resolve();

            expect(element.className).toBe('y x2');

            dispose();
            write(a, 'x3');
            write(b, 'y3');
            await Promise.resolve();

            expect(element.className).toBe('y x2');
        });

        it('merges with a hand-written setList on the same element', async () => {
            let s = signal('on');

            setClass(element as unknown as Element, ['base', () => read(s)]);
            setList(element as unknown as Element, 'class', 'extra');

            expect(element.className).toBe('base extra on');

            write(s, 'off');
            await Promise.resolve();

            expect(element.className).toBe('base extra off');
        });

        it('appends its static seed to a list another writer already created', () => {
            setList(element as unknown as Element, 'class', () => 'first');
            setClass(element as unknown as Element, ['second third']);

            expect(element.className).toBe('second third first');
        });

        it('writes a list nothing binds straight to the attribute, without list state', () => {
            setClass(element as unknown as Element, ['a', 'b c', ['d', null]]);

            expect(element.className).toBe('a b c d');
            expect(element[STORE]).toBeUndefined();
        });

        it('keeps what static writers appended when a reactive writer arrives', async () => {
            let s = signal('on');

            element.setAttribute('class', 'clone');
            setList(element as unknown as Element, 'class', 'one');
            setList(element as unknown as Element, 'class', ['two']);

            expect(element.className).toBe('clone one two');

            setList(element as unknown as Element, 'class', () => read(s));

            expect(element.className).toBe('clone one two on');

            write(s, 'off');
            await Promise.resolve();

            expect(element.className).toBe('clone one two off');
        });

        it('seeds from the attribute a static writer already appended to', () => {
            setList(element as unknown as Element, 'style', 'color: red');
            setStyle(element as unknown as Element, ['width: 1px', () => 'opacity: 1']);

            expect(element.style.color).toBe('red');
            expect(element.style.width).toBe('1px');
            expect(element.style.opacity).toBe('1');
        });

        it('writes style objects and strings as one declaration list', async () => {
            let width = signal(10);

            setStyle(element as unknown as Element, ['color: red', () => ({ width: `${read(width)}px` }), 'opacity: 1']);

            expect(element.style.color).toBe('red');
            expect(element.style.width).toBe('10px');
            expect(element.style.opacity).toBe('1');

            write(width, 20);
            await Promise.resolve();

            expect(element.style.width).toBe('20px');
            expect(element.style.color).toBe('red');
        });

        it('sets a changed declaration value through setProperty, leaving the rest of the style alone', async () => {
            let width = signal(10),
                written: string[] = [];

            setStyle(element as unknown as Element, ['color: red', () => `width: ${read(width)}px`]);

            let style = element.style,
                set = style.setProperty.bind(style);

            Object.defineProperty(style, 'cssText', {
                configurable: true,
                get: () => '',
                set(value: string) {
                    written.push(value);
                }
            });
            style.setProperty = (property: string, value: string | null, priority?: string) => {
                written.push(`${property}=${value}${priority ? '!' + priority : ''}`);
                set(property, value, priority);
            };

            write(width, 20);
            await Promise.resolve();

            expect(written).toEqual(['width=20px']);
            expect(element.style.width).toBe('20px');
            expect(element.style.color).toBe('red');
        });

        it('keeps the priority of an important declaration', async () => {
            let width = signal(10);

            setStyle(element as unknown as Element, ['', () => `width: ${read(width)}px !important`]);
            write(width, 20);
            await Promise.resolve();

            expect(element.style.getPropertyValue('width')).toBe('20px');
            expect(element.style.getPropertyPriority('width')).toBe('important');
        });

        it('rewrites the whole style when a part changes a declaration name', async () => {
            let horizontal = signal(true);

            setStyle(element as unknown as Element, ['', () => read(horizontal) ? 'width: 10px' : 'height: 10px']);
            write(horizontal, false);
            await Promise.resolve();

            expect(element.style.width).toBe('');
            expect(element.style.height).toBe('10px');
        });

        it('rewrites the whole style when another writer declares the same name', async () => {
            let width = signal(10);

            setStyle(element as unknown as Element, ['width: 1px', () => `width: ${read(width)}px`]);

            expect(element.style.width).toBe('10px');

            write(width, 20);
            await Promise.resolve();

            expect(element.style.width).toBe('20px');
            expect(element.getAttribute('style')).toBe('width: 20px;');
        });

        it('leaves class and style to the merged call when setProperties is told so', () => {
            let attributes = { class: 'from-spread', id: 'x', style: 'color: red' };

            setProperties(element as unknown as Element, attributes, true);
            setClass(element as unknown as Element, ['own', attributes.class]);
            setStyle(element as unknown as Element, ['', attributes.style]);

            expect(element.id).toBe('x');
            expect(element.className).toBe('own from-spread');
            expect(element.style.color).toBe('red');
        });
    });

    describe('class arrays and style objects', () => {
        it('keeps every entry of an array a class binding returns', async () => {
            let s = signal('b');

            setList(element as unknown as Element, 'class', () => ['a', read(s)]);

            expect([...element.classList].sort()).toEqual(['a', 'b']);

            write(s, 'c');

            await Promise.resolve();

            expect([...element.classList].sort()).toEqual(['a', 'c']);
        });

        it('drops false, null and empty entries of a returned class array', async () => {
            let s = signal(false);

            setList(element as unknown as Element, 'class', () => ['a', read(s) && 'b', null, '', undefined]);

            expect(element.className).toBe('a');

            write(s, true);

            await Promise.resolve();

            expect([...element.classList].sort()).toEqual(['a', 'b']);
        });

        it('writes a returned class array once per change', async () => {
            let a = signal(true),
                b = signal(true),
                writes = 0;

            setList(element as unknown as Element, 'class', () => [read(a) && 'x', read(b) && 'y', 'z']);

            let observer = new MutationObserver((records) => {
                writes += records.length;
            });

            observer.observe(element, { attributeFilter: ['class'], attributes: true });
            write(a, false);
            write(b, false);

            await Promise.resolve();
            await new Promise((resolve) => setTimeout(resolve));

            expect(element.className).toBe('z');
            expect(writes).toBe(1);

            observer.disconnect();
        });

        it('keeps a static class beside a returned class array', async () => {
            let s = signal('b');

            element.setAttribute('class', 'static');
            setList(element as unknown as Element, 'class', () => ['a', read(s)]);
            write(s, 'c');

            await Promise.resolve();

            expect([...element.classList].sort()).toEqual(['a', 'c', 'static']);
        });

        it('applies a static style object, skipping null, undefined, false and empty values', () => {
            setList(element as unknown as Element, 'style', {
                '--depth': 2,
                color: 'red',
                height: undefined,
                margin: false,
                opacity: 0,
                padding: '',
                width: null
            });

            expect(element.style.getPropertyValue('--depth')).toBe('2');
            expect(element.style.color).toBe('red');
            expect(element.style.opacity).toBe('0');
            expect(element.style.height).toBe('');
            expect(element.style.margin).toBe('');
            expect(element.style.padding).toBe('');
            expect(element.style.width).toBe('');
        });

        it('merges a style object with the static style attribute', () => {
            element.setAttribute('style', 'color: red');
            setList(element as unknown as Element, 'style', { 'font-size': '14px' });

            expect(element.style.color).toBe('red');
            expect(element.style.fontSize).toBe('14px');
        });

        it('updates and removes properties of a returned style object', async () => {
            let depth = signal<number | undefined>(1);

            setList(element as unknown as Element, 'style', () => ({ '--depth': read(depth), color: 'red' }));

            expect(element.style.getPropertyValue('--depth')).toBe('1');

            write(depth, 2);

            await Promise.resolve();

            expect(element.style.getPropertyValue('--depth')).toBe('2');
            expect(element.style.color).toBe('red');

            write(depth, undefined);

            await Promise.resolve();

            expect(element.style.getPropertyValue('--depth')).toBe('');
            expect(element.style.color).toBe('red');
        });

        it('does not write a returned style object whose declarations are unchanged', async () => {
            let other = signal(0),
                writes = 0;

            setList(element as unknown as Element, 'style', () => ({ color: read(other) >= 0 ? 'red' : 'blue' }));

            let observer = new MutationObserver((records) => {
                writes += records.length;
            });

            observer.observe(element, { attributeFilter: ['style'], attributes: true });
            write(other, 1);

            await Promise.resolve();
            await new Promise((resolve) => setTimeout(resolve));

            expect(element.style.color).toBe('red');
            expect(writes).toBe(0);

            observer.disconnect();
        });

        it('keeps a static style beside a returned style object', async () => {
            let width = signal('10px');

            element.setAttribute('style', 'color: red');
            setList(element as unknown as Element, 'style', () => ({ width: read(width) }));
            write(width, '20px');

            await Promise.resolve();

            expect(element.style.color).toBe('red');
            expect(element.style.width).toBe('20px');
        });

        it('mixes style strings and objects in one returned array', async () => {
            let s = signal('1');

            setList(element as unknown as Element, 'style', () => ['color: red', { '--a': read(s) }]);

            expect(element.style.color).toBe('red');
            expect(element.style.getPropertyValue('--a')).toBe('1');

            write(s, '2');

            await Promise.resolve();

            expect(element.style.color).toBe('red');
            expect(element.style.getPropertyValue('--a')).toBe('2');
        });

        it('composes separate class bindings without either dropping the other', async () => {
            let a = signal(true),
                b = signal(true);

            setList(element as unknown as Element, 'class', () => [read(a) && 'a', 'shared']);
            setList(element as unknown as Element, 'class', () => [read(b) && 'b']);
            write(a, false);

            await Promise.resolve();

            expect([...element.classList].sort()).toEqual(['b', 'shared']);
        });

        it('routes a class array and style object through setProperties', async () => {
            let active = signal(false),
                depth = signal(1);

            setProperties(element as unknown as Element, {
                class: () => ['overlay', read(active) && '--active'],
                style: () => ({ '--depth': read(depth) })
            });
            write(active, true);
            write(depth, 3);

            await Promise.resolve();

            expect([...element.classList].sort()).toEqual(['--active', 'overlay']);
            expect(element.style.getPropertyValue('--depth')).toBe('3');
        });
    });

    describe('setProperties event handler routing', () => {
        it('routes onclick handler function to runtime/delegate', () => {
            let clicked = false;

            setProperties(element as unknown as Element, {
                onclick: () => { clicked = true; }
            });

            element.dispatchEvent(new MouseEvent('click', { bubbles: true }));

            expect(clicked).toBe(true);
        });

        it('routes onmousedown handler function to runtime/delegate', () => {
            let fired = false;

            setProperties(element as unknown as Element, {
                onmousedown: () => { fired = true; }
            });

            element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

            expect(fired).toBe(true);
        });

        it('routes onfocus handler function to runtime/on (direct attach)', () => {
            let focused = false;

            setProperties(element as unknown as Element, {
                onfocus: () => { focused = true; }
            });

            element.dispatchEvent(new FocusEvent('focus'));

            expect(focused).toBe(true);
        });

        it('routes non-event function property via reactive', () => {
            let s = signal('hello');

            setProperties(element as unknown as Element, {
                'data-val': () => read(s)
            });

            expect(element.getAttribute('data-val')).toBe('hello');
        });
    });

    // A value is cut into tokens the same way whether it holds one or several, and every writer of an element's
    // list reads and writes the one list state for as long as the element lives
    describe('list tokens', () => {
        it('normalises a single static token like one of several', () => {
            setClass(element as unknown as Element, ['', '  solo  ']);

            expect(element.className).toBe('solo');

            let other = document.createElement('div');

            setClass(other as unknown as Element, ['base', '   ', 'a	b', '', ' x ']);

            expect(other.className).toBe('base a	b x');
        });

        it('normalises a single static declaration, with and without its semicolon', () => {
            setStyle(element as unknown as Element, ['', '  color: red  ']);

            expect(element.getAttribute('style')).toBe('color: red;');

            let other = document.createElement('div');

            setStyle(other as unknown as Element, ['', ' color: red ; ', '   ']);

            expect(other.getAttribute('style')).toBe('color: red;');
        });

        it('diffs a part moving between none, one padded and several tokens', () => {
            let value = signal<unknown>(' on ');

            root(() => {
                setClass(element as unknown as Element, ['base', () => read(value)]);
            });

            expect(element.className).toBe('base on');

            write(value, 'on');
            flush();

            expect(element.className).toBe('base on');

            write(value, 'a  b ');
            flush();

            expect(element.className).toBe('base a b');

            write(value, '   ');
            flush();

            expect(element.className).toBe('base');

            write(value, 'b');
            flush();

            expect(element.className).toBe('base b');

            write(value, false);
            flush();

            expect(element.className).toBe('base');
        });

        it('diffs a style part moving between none, one and several declarations', () => {
            let value = signal<unknown>(' color: red ');

            root(() => {
                setStyle(element as unknown as Element, ['', () => read(value)]);
            });

            expect(element.style.color).toBe('red');

            write(value, 'color: blue; margin: 0');
            flush();

            expect(element.style.color).toBe('blue');
            expect(element.style.margin).toBe('0px');

            write(value, 'margin: 0');
            flush();

            expect(element.style.color).toBe('');
            expect(element.style.margin).toBe('0px');

            write(value, '');
            flush();

            expect(element.getAttribute('style') || '').toBe('');
        });

        it('keeps every writer on one list as writers join after the first run', () => {
            let first = signal<unknown>('one'),
                second = signal<unknown>(false);

            root(() => {
                setClass(element as unknown as Element, ['base', () => read(first)]);
                setList(element as unknown as Element, 'class', 'late');
                setList(element as unknown as Element, 'class', () => read(second));
                setProperties(element as unknown as Element, { class: 'spread' });
            });

            expect(element.className.split(' ').sort()).toEqual(['base', 'late', 'one', 'spread']);

            write(first, 'uno');
            flush();

            expect(element.className.split(' ').sort()).toEqual(['base', 'late', 'spread', 'uno']);

            write(second, 'two');
            flush();

            expect(element.className.split(' ').sort()).toEqual(['base', 'late', 'spread', 'two', 'uno']);

            write(first, null);
            write(second, null);
            flush();

            expect(element.className.split(' ').sort()).toEqual(['base', 'late', 'spread']);
        });

        it('creates the list of a reactive setList on an element with a static attribute', () => {
            let value = signal<unknown>('on');

            element.setAttribute('class', 'given');

            root(() => {
                setList(element as unknown as Element, 'class', () => read(value));
            });

            expect(element.className).toBe('given on');

            write(value, 'off');
            flush();

            expect(element.className).toBe('given off');

            write(value, '');
            flush();

            expect(element.className).toBe('given');
        });
    });
});
