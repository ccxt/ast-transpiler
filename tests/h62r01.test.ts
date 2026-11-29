import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// `xs.length` on a `const xs = this.orders` alias reads the typed cache field's size
const base = 'export interface Dict { [key: string]: any }\nexport type Int = number | undefined;\n' +
    'export class ArrayCache extends Array<any> { hashmap: Dict = {}; }\n' +
    'export default class Exchange {\n    orders: ArrayCache = undefined;\n    other: any = undefined;\n' +
    '    safeString (o: any, k: any, d: any = undefined): string { return o; }\n' +
    '    extend (a: any, b: any = undefined): any { return a; }\n' +
    '    hold (x: any): any { return x; }\n}\n';
const venue = "import Exchange from '../base/Exchange.js';\nimport type { Dict, Int } from '../base/Exchange.js';\n" +
    'export default class venue extends Exchange {\n' +
    '    aliasLoop (message: Dict) {\n        const orders = this.orders;\n' +
    "        for (let i = 0; i < orders.length; i++) {\n            const row = orders[i];\n            orders[i] = this.extend (row, { 'a': 1 });\n            this.hold (orders);\n        }\n    }\n" +
    '    laterWrite (message: Dict) {\n        const orders = this.orders;\n        this.orders = undefined;\n' +
    '        for (let i = 0; i < orders.length; i++) {\n            const row = orders[i];\n            orders[i] = this.extend (row, {});\n            this.hold (orders);\n        }\n    }\n' +
    '    letAlias (message: Dict) {\n        let orders = this.orders;\n        orders = this.other;\n' +
    '        for (let i = 0; i < orders.length; i++) {\n            this.hold (orders[i]);\n        }\n    }\n' +
    '    untypedField (message: Dict) {\n        const rows = this.other;\n' +
    '        for (let i = 0; i < rows.length; i++) {\n            const row = rows[i];\n            rows[i] = this.extend (row, {});\n            this.hold (rows);\n        }\n    }\n' +
    '    paramRecv (rows: any) {\n        for (let i = 0; i < rows.length; i++) {\n            rows[i] = this.extend (rows[i], {});\n        }\n        this.hold (rows);\n    }\n}\n';

describe ('rust length of a const alias of a typed cache field', () => {
    let out = '';
    let root = '';
    const method = (name: string) => { const at = out.indexOf ('fn ' + name + '('); const next = out.indexOf ('\n    pub fn ', at + 1); return out.slice (at, next < 0 ? undefined : next); };
    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h62r01-'));
        fs.mkdirSync (path.join (root, 'ts', 'src', 'base'), { recursive: true });
        fs.mkdirSync (path.join (root, 'ts', 'src', 'pro'), { recursive: true });
        fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'Exchange.ts'), base);
        fs.writeFileSync (path.join (root, 'ts', 'src', 'pro', 'venue.ts'), venue);
        const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        out = transpiler.transpileRustByPath (path.join (root, 'ts', 'src', 'pro', 'venue.ts')).content;
    });
    afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
    test ('positive: the alias length reads the field size', () => {
        const text = method ('aliasLoop');
        expect (text).toContain ('CacheSlot::size(&self.orders)');
        expect (text).not.toContain ('get_array_length(');
    });
    test ('negative: a later write of the field keeps the helper', () => {
        const text = method ('laterWrite');
        expect (text).not.toContain ('CacheSlot::size(&self.orders)');
    });
    test ('negative: a reassigned let alias keeps the helper', () => {
        const text = method ('letAlias');
        expect (text).not.toContain ('CacheSlot::size(');
    });
    test ('negative: an untyped field alias keeps the helper', () => {
        const text = method ('untypedField');
        expect (text).not.toContain ('CacheSlot::size(');
        expect (text).toContain ('get_array_length(&rows)');
    });
    test ('negative: an untyped parameter keeps the helper', () => {
        const text = method ('paramRecv');
        expect (text).not.toContain ('CacheSlot::size(');
    });
});
