import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// `m[keys[i]]` (read only, `keys` a const `Object.keys (..)` list) on a proven plain dict place reads the map by the element's own string
const base = 'export interface Dict { [key: string]: any }\nexport interface Dictionary<T> { [key: string]: T }\nexport type Int = number | undefined;\n' +
    'export default class Exchange {\n    events: Dictionary<any> | undefined = undefined;\n    other: any = undefined;\n' +
    '    safeString (o: any, k: any, d: any = undefined): string { return o; }\n' +
    '    extend (a: any, b: any = undefined): any { return a; }\n' +
    '    hold (x: any): any { return x; }\n}\n';
const venue = "import Exchange from './base/Exchange.js';\nimport type { Dict, Int } from './base/Exchange.js';\n" +
    'export default class venue extends Exchange {\n' +
    '    fieldRead () {\n        const keys = Object.keys (this.events);\n        const result = [];\n' +
    '        for (let i = 0; i < keys.length; i++) {\n            const event = this.events[keys[i]];\n            result.push (event);\n        }\n        return result;\n    }\n' +
    '    fieldWrite () {\n        const keys = Object.keys (this.events);\n' +
    '        for (let i = 0; i < keys.length; i++) {\n            this.events[keys[i]] = 1;\n        }\n    }\n' +
    '    anyParam (rows: any) {\n        const keys = Object.keys (rows);\n        const result = [];\n' +
    '        for (let i = 0; i < keys.length; i++) {\n            const row = rows[keys[i]];\n            result.push (row);\n        }\n        return result;\n    }\n' +
    '    untypedField () {\n        const keys = Object.keys (this.other);\n        const result = [];\n' +
    '        for (let i = 0; i < keys.length; i++) {\n            const row = this.other[keys[i]];\n            result.push (row);\n        }\n        return result;\n    }\n' +
    '    letKeys () {\n        let keys = Object.keys (this.events);\n        keys = this.other;\n        const result = [];\n' +
    '        for (let i = 0; i < keys.length; i++) {\n            const event = this.events[keys[i]];\n            result.push (event);\n        }\n        return result;\n    }\n' +
    '    notKeys (names: any) {\n        const result = [];\n' +
    '        for (let i = 0; i < names.length; i++) {\n            const event = this.events[names[i]];\n            result.push (event);\n        }\n        return result;\n    }\n' +
    '    otherKeys () {\n        const keys = Object.keys (this.other);\n        const result = [];\n' +
    '        for (let i = 0; i < keys.length; i++) {\n            const event = this.events[keys[i]];\n            result.push (event);\n        }\n        return result;\n    }\n' +
    '    chained () {\n        const keys = Object.keys (this.events);\n        const result = [];\n' +
    "        for (let i = 0; i < keys.length; i++) {\n            const id = this.events[keys[i]]['id'];\n            result.push (id);\n        }\n        return result;\n    }\n}\n";
const NATIVE = '(self.events.as_map(), keys.get(i as usize).and_then(Value::as_str)) { __m.get(__k).cloned().unwrap_or(Value::Null) } else { Value::Null }';

describe ('rust map read keyed by an element of an Object.keys list', () => {
    let out = '';
    let root = '';
    const method = (name: string) => { const at = out.indexOf ('fn ' + name + '('); const next = out.indexOf ('\n    pub fn ', at + 1); return out.slice (at, next < 0 ? undefined : next); };
    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h63r03-'));
        fs.mkdirSync (path.join (root, 'ts', 'src', 'base'), { recursive: true });
        fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'Exchange.ts'), base);
        fs.writeFileSync (path.join (root, 'ts', 'src', 'venue.ts'), venue);
        const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        out = transpiler.transpileRustByPath (path.join (root, 'ts', 'src', 'venue.ts')).content;
    });
    afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
    test ('positive: a declared dict field read by its keys element is the map lookup', () => {
        const text = method ('fieldRead');
        expect (text).toContain ('let mut event: Value = (if let (Some(__m), Some(__k)) = ' + NATIVE + ');');
        expect (text).not.toContain ('get_value(');
    });
    test ('negative: a write target keeps its own form', () => {
        expect (method ('fieldWrite')).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
    test ('negative: an untyped parameter receiver keeps the helper', () => {
        const text = method ('anyParam');
        expect (text).toContain ('get_value(&rows, ');
        expect (text).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
    test ('negative: an untyped field receiver keeps the helper', () => {
        const text = method ('untypedField');
        expect (text).toContain ('get_value(&self.other, ');
        expect (text).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
    test ('negative: a reassigned keys list keeps the helper', () => {
        expect (method ('letKeys')).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
    test ('negative: a list that is not an Object.keys result keeps the helper', () => {
        expect (method ('notKeys')).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
    test ('negative: the key list of another map keeps the helper', () => {
        expect (method ('otherKeys')).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
    test ('negative: the inner link of a chain is not rewritten', () => {
        expect (method ('chained')).not.toContain ('and_then(Value::as_str)) { __m.get(__k)');
    });
});
