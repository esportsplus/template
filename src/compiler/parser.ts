import { ATTRIBUTE_DELIMITERS, SLOT_HTML } from '../constants';
import { PACKAGE_NAME, TYPES } from './constants';


type AttributeMetadata = { clean: string; names: string[]; parts: AttributePart[]; static: Record<string, string> };

type AttributePart = { group: number; prefix: string; suffix: string };

type NodePath = ('firstChild' | 'firstElementChild' | 'nextElementSibling' | 'nextSibling')[];


const MASK = '\0';

const NODE_CLOSING = 1;

const NODE_COMMENT = 2;

const NODE_ELEMENT = 3;

const NODE_SLOT = 4;

const NODE_VOID = 5;

const NODE_WHITELIST: Record<string, number> = {
    '!': NODE_COMMENT,
    '/': NODE_CLOSING
};

const REGEX_ATTRIBUTE_WHITESPACE = /[\t\n\f\r ]/;

const REGEX_CLEANUP_WHITESPACE = /\s+/g;

const REGEX_CLOSING_TAGS_END = /(?:<\/[a-z][\w-]*>)+$/i;

const REGEX_DYNAMIC_ATTRIBUTE = /\s+[^\s"'<>/=]+\s*=\s*(?:"((?:{{\$}})+)"|'((?:{{\$}})+)'|({{\$}}))/g;

const REGEX_EMPTY_ATTRIBUTE = /\s+(?:class|id|style|on[\w-:]+)\s*=\s*(?:["']\s*["']|(?=>))/g;

const REGEX_EMPTY_TEXT_NODES = /(>|}|\s)\s+(<|{|\s)/g;

const REGEX_INLINE_EVENT = /\s(on[\w-:]*)\s*=\s*(["'])(.*?)\2/gi;

const REGEX_MASK = /\0(\d+)\0/g;

const REGEX_QUOTED_VALUE = /(["'])([\s\S]*?)\1/g;

const REGEX_SLOT_ATTRIBUTES = /<([\w-]+)([^><]*{{\$}}[^><]*)>/g;

const REGEX_SLOT_NODES = /<([\w-]+|[/!])(?:([^><]*{{\$}}[^><]*)|(?:[^><]*))?>|{{\$}}/g;

const REGEX_TAG = /<[\w!/?-]+(?:"[^"]*"|'[^']*'|[^'">])*>/g;

const REGEX_TAG_NAME = /^<([\w-]+)/;

const REGEX_TAG_TRAILING_WHITESPACE = /\s+>$/;

// Only unquote values in the HTML unquoted-attribute-safe subset AND followed by a proper
// terminator ([\s>]); a value abutting '/>' would swallow the slash into the unquoted value
const REGEX_UNQUOTED_ATTRIBUTE = /([\w:-]+)="([\w./:-]+)"(?=[\s>])/g;

const SLOT_MARKER = '{{$}}';


// Whitespace inside an attribute is data, not an empty child text node. Shield it
// while applying the existing child-text and clone cleanup rules.
function outsideAttributeValues(html: string, transform: (html: string) => string): string {
    let marker = MASK,
        mask = REGEX_MASK,
        values: string[] = [];

    // Template text holding the marker itself (a NUL escape) widens it until it cannot collide
    if (html.includes(marker)) {
        while (html.includes(marker)) {
            marker += MASK;
        }

        mask = new RegExp(marker + '(\\d+)' + marker, 'g');
    }

    let masked = html.replace(REGEX_TAG, tag =>
        tag.replace(REGEX_QUOTED_VALUE, (quoted: string, quote: string, value: string) => {
            if (!value) {
                return quoted;
            }

            let id = values.push(value) - 1;

            return quote + marker + id + marker + quote;
        })
    );

    masked = transform(masked);

    return values.length ? masked.replace(mask, (_, id) => values[Number(id)]) : masked;
}


[
    // html
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'keygen', 'link', 'menuitem', 'meta', 'param', 'source', 'track', 'wbr',

    // svg
    'animate', 'animateMotion', 'animateTransform', 'circle', 'ellipse',
    'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feConvolveMatrix',
    'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight', 'feDropShadow', 'feFlood',
    'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feImage', 'feMergeNode',
    'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile', 'feTurbulence',
    'hatch', 'hatchpath', 'image', 'line', 'mpath', 'path', 'polygon', 'polyline',
    'rect', 'set', 'stop', 'use', 'view'
].forEach(tag => { NODE_WHITELIST[tag] = NODE_VOID; });


// Literal text abutting a slot marker belongs to that slot's value, never to the emitted clone:
// scanning an element's attribute segment hands each run to the marker it touches (as prefix or
// suffix) and rebuilds the segment without it - the run is already in `buffer`, so nothing is
// re-cut out of the source. `group` ties every marker sharing one value (or one class/style token)
// together, so a value carrying several markers still emits a single binding.
function metadata(found: string): AttributeMetadata {
    let attribute = '',
        buffer = '',
        clean = '',
        delimiter = '',
        group = 0,
        // Where each class/style attribute sits in 'clean', and how many markers it holds
        lists: { end: number; markers: number; name: string; start: number }[] = [],
        names: string[] = [],
        parts: AttributePart[] = [],
        pending = -1,
        quote = '',
        statics: Record<string, string> = {};

    for (let match of found.matchAll(REGEX_INLINE_EVENT)) {
        if (!match[3].includes(SLOT_MARKER)) {
            throw new Error(`${PACKAGE_NAME}: inline event handlers are not supported`);
        }
    }

    // One past the end: the sentinel closes the trailing value without duplicating the flush
    for (let i = 0, n = found.length; i <= n; i++) {
        let char = i < n ? found[i] : '',
            close = false,
            separate = false;

        if (char === '') {
            close = true;
        }
        else if (char === '{' && found.startsWith(SLOT_MARKER, i)) {
            names.push(attribute || TYPES.Attributes);
            parts.push({ group, prefix: buffer, suffix: '' });

            buffer = '';
            clean += SLOT_MARKER;
            i += SLOT_MARKER.length - 1;
            pending = parts.length - 1;

            let open = lists.at(-1);

            if (attribute && open !== undefined && open.end === -1) {
                open.markers++;

                if (!quote) {
                    open.end = clean.length;
                }
            }

            // A quoted value ('a ${x} b ${y}') groups several markers under one attribute name,
            // so keep `attribute` while the quote is open. An unquoted attribute value (name=${x})
            // or a bare spread (${x}) is a single, self-contained marker — the next marker cannot
            // belong to the same attribute. Whitespace between markers is collapsed upstream, so
            // abutting markers reach here with no separator to reset `attribute`; clear it now, or
            // the following marker inherits this one's name (e.g. a spread after onanimationend=${}
            // wrongly compiling to delegate('animationend', spread)).
            if (!quote) {
                attribute = '';
                delimiter = '';
            }

            continue;
        }
        else if (char === '=' && !quote) {
            attribute = buffer;
            delimiter = ATTRIBUTE_DELIMITERS[attribute] || '';

            if (delimiter) {
                lists.push({ end: -1, markers: 0, name: attribute, start: clean.length });
            }

            clean += buffer + char;
            buffer = '';
            continue;
        }
        else if (char === '"' || char === "'") {
            if (!quote) {
                if (attribute) {
                    quote = char;
                }

                clean += char;
                continue;
            }
            else if (quote === char) {
                close = true;
            }
        }
        else if (REGEX_ATTRIBUTE_WHITESPACE.test(char)) {
            if (!quote) {
                close = true;
            }
            else if (delimiter === ' ') {
                separate = true;
            }
        }
        else if (quote && char === delimiter) {
            separate = true;
        }

        if (close || separate) {
            if (pending !== -1) {
                parts[pending].suffix = buffer;
                pending = -1;
            }
            else if (buffer) {
                clean += buffer;

                if (delimiter) {
                    let token = buffer.trim();

                    if (token) {
                        statics[attribute] = statics[attribute] ? statics[attribute] + delimiter + token : token;
                    }
                }
            }

            buffer = '';
            clean += char;
            group++;

            if (close) {
                let open = lists.at(-1);

                if (attribute && open !== undefined && open.end === -1) {
                    open.end = clean.length;
                }

                attribute = '';
                delimiter = '';
                quote = '';
            }

            continue;
        }

        buffer += char;
    }

    // A class or style list the element binds, or a spread may write, is written whole by the element's
    // compiled setClass/setStyle call, its static tokens included: the clone keeps only its markers
    let spread = names.includes(TYPES.Attributes);

    for (let i = lists.length - 1; i >= 0; i--) {
        let { end, markers, name, start } = lists[i];

        if (end !== -1 && (spread || names.includes(name))) {
            clean = clean.slice(0, start) + SLOT_MARKER.repeat(markers) + ' ' + clean.slice(end);
        }
    }

    // Remove only attributes whose values belong to runtime bindings. Keep the
    // markers for slot ordering, and preserve intentional static empty attributes.
    clean = clean.replace(REGEX_DYNAMIC_ATTRIBUTE, (_, double, single, bare) => ' ' + (double || single || bare));

    return { clean, names, parts, static: statics };
}

function methods(children: number, copy: NodePath, first: NodePath[number], next: NodePath[number]) {
    let length = copy.length,
        // oxlint-disable-next-line unicorn/no-new-array -- preallocated to its final length, every slot is written next
        result: NodePath = new Array(length + 1 + children);

    for (let i = 0, n = length; i < n; i++) {
        result[i] = copy[i];
    }

    result[length] = first;

    for (let i = 0, n = children; i < n; i++) {
        result[length + 1 + i] = next;
    }

    return result;
}

// Provably DOM-equivalent shrink of the emitted html: the fragment parser auto-closes every open
// element at end of input (so the trailing closing-tag run is redundant), and inside a tag,
// whitespace before '>' is insignificant and unquoted values in the safe subset parse identically.
// Text content, comments and mid-stream closing tags are never touched.
function minify(html: string) {
    return html
        .replace(REGEX_CLOSING_TAGS_END, '')
        .replace(REGEX_TAG, tag => tag[1] === '!'
            ? tag
            : tag.replace(REGEX_TAG_TRAILING_WHITESPACE, '>').replace(REGEX_UNQUOTED_ATTRIBUTE, '$1=$2'));
}


// Whether the emitted html is one element and nothing else at its top level: its clone is that element, with no
// fragment around it. Text, comments and slot markers beside it are roots of their own.
function single(html: string) {
    if (html[0] !== '<' || html[1] === '!' || html[1] === '/') {
        return false;
    }

    let depth = 0,
        index = 0,
        roots = 0;

    for (let match of html.matchAll(REGEX_TAG)) {
        let tag = match[0],
            start = match.index ?? 0;

        if (start > index && depth === 0) {
            roots++;
        }

        index = start + tag.length;

        if (tag[1] === '/') {
            if (NODE_WHITELIST[tag.slice(2, -1).trim().toLowerCase()] !== NODE_VOID) {
                depth--;
            }

            continue;
        }

        if (depth === 0) {
            roots++;
        }

        if (roots > 1) {
            return false;
        }

        if (tag[1] === '!' || tag.at(-2) === '/') {
            continue;
        }

        let name = REGEX_TAG_NAME.exec(tag);

        if (name === null) {
            return false;
        }

        if (NODE_WHITELIST[name[1].toLowerCase()] !== NODE_VOID) {
            depth++;
        }
    }

    return roots === 1 && (index === html.length || depth > 0);
}


const parse = (literals: string[]) => {
    let html = outsideAttributeValues(literals.join(SLOT_MARKER), value => value
            .replace(REGEX_EMPTY_TEXT_NODES, '$1$2')
            .replace(REGEX_CLEANUP_WHITESPACE, ' ')
            .trim()),
        n = literals.length - 1;

    if (n === 0) {
        html = minify(html);

        return { html, single: single(html), slots: null };
    }

    let cache: Record<string, AttributeMetadata> = {},
        metas: AttributeMetadata[] = [];

    // Every pass below (node walk, slot paths, emitted clone) reads html AFTER the text owned by
    // an attribute binding is gone, so no downstream pass has to re-cut it back out. Elements are
    // rewritten in document order, which is the order the node walk consumes their metadata in.
    html = html.replace(REGEX_SLOT_ATTRIBUTES, (_, name: string, found: string) => {
        let meta = cache[found] ??= metadata(found);

        metas.push(meta);

        return '<' + name + meta.clean + '>';
    });

    let buffer = '',
        cursor = 0,
        index = 0,
        level = 0,
        levels = [{ children: 0, elements: 0, path: [] as NodePath }],
        parsed = html.split(SLOT_MARKER),
        pending: { level: typeof levels[number]; offset: number; ordinal: number; slot: number }[] = [],
        slot = 0,
        slots: (
            { mode?: 'last' | 'sole'; path: NodePath; type: TYPES.Node } |
            { attributes: AttributeMetadata; path: NodePath; type: TYPES.Attribute }
        )[] = [];

    {
        for (let match of html.matchAll(REGEX_SLOT_NODES)) {
            let parent = levels[level],
                type = match[1] === undefined ? NODE_SLOT : (
                    NODE_WHITELIST[match[1].toLowerCase()] ||
                    (match[0].at(-2) === '/' ? NODE_VOID : NODE_ELEMENT)
                );

            if ((match.index ?? 0) > index) {
                parent.children++;
            }

            if (type === NODE_ELEMENT || type === NODE_VOID) {
                let attr = match[2],
                    path = parent.path.length
                        ? methods(parent.elements, parent.path, 'firstElementChild', 'nextElementSibling')
                        : methods(parent.children, [], 'firstChild', 'nextSibling');

                if (attr) {
                    let attrs = metas[cursor++];

                    if (!attrs) {
                        throw new Error(`${PACKAGE_NAME}: attribute metadata could not be found for '${attr}'`);
                    }

                    slots.push({ attributes: attrs, path, type: TYPES.Attribute });

                    for (let i = 0, n = attrs.names.length; i < n; i++) {
                        buffer += parsed[slot++];
                    }
                }

                if (type === NODE_ELEMENT) {
                    levels[++level] = { children: 0, elements: 0, path };
                }

                parent.elements++;
            }
            else if (type === NODE_SLOT) {
                buffer += parsed[slot++];

                let offset = buffer.length;

                buffer += SLOT_HTML;
                pending.push({ level: parent, offset, ordinal: parent.children, slot: slots.length });
                slots.push({
                    path: methods(parent.children, parent.path, 'firstChild', 'nextSibling'),
                    type: TYPES.Node
                });
            }

            if (n === slot) {
                buffer += parsed[slot++];
            }

            if (type === NODE_CLOSING) {
                // A void-classified element (rect, circle, path, input, ...) never opened a level,
                // so an explicit end tag for it is redundant markup the fragment parser drops.
                // Popping a level here corrupts every following sibling/child path, so skip it.
                // The same lowercased lookup as the open scan keeps open/close symmetric.
                if (NODE_WHITELIST[match[0].slice(2, -1).trim().toLowerCase()] !== NODE_VOID) {
                    level--;
                }
            }
            else {
                parent.children++;
            }

            index = (match.index ?? 0) + match[0].length;
        }
    }

    {
        let elide: number[] = [];

        for (let i = 0, m = pending.length; i < m; i++) {
            let p = pending[i];

            if (p.level.path.length === 0 || p.ordinal !== p.level.children - 1) {
                continue;
            }

            let node = slots[p.slot];

            if (node.type !== TYPES.Node) {
                continue;
            }

            node.mode = p.level.children === 1 ? 'sole' : 'last';
            node.path = p.level.path.slice();
            elide.push(p.offset);
        }

        if (elide.length) {
            elide.sort((a, b) => b - a);

            for (let i = 0, m = elide.length; i < m; i++) {
                let offset = elide[i];

                buffer = buffer.slice(0, offset) + buffer.slice(offset + SLOT_HTML.length);
            }
        }
    }

    buffer = outsideAttributeValues(buffer, value => value
        .replace(REGEX_EMPTY_ATTRIBUTE, '')
        .replace(REGEX_CLEANUP_WHITESPACE, ' '));

    buffer = minify(buffer);

    return {
        html: buffer,
        single: single(buffer),
        slots: slots.length ? slots : null
    };
};


export default { minify, parse };
export type { AttributeMetadata };
