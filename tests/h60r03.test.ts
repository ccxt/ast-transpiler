import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// `this.orders[i]` on a typed cache field reads the row off the handle instead of boxing the cache for `get_value`.
describe('rust ws cache row read on a typed cache', () => {
    const FILES: Record<string, string> = {
        'ts/src/base/ws/Cache.ts': 'export class ArrayCache {\n    hashmap: any = {};\n    constructor (maxSize: any = undefined) {}\n    append (item: any) {}\n}\n',
        'ts/src/base/Exchange.ts': [
            "import { ArrayCache } from './ws/Cache.js';",
            'export interface Dict { [key: string]: any }',
            'export default class Exchange {',
            '    options: Dict = {};',
            '    orders: ArrayCache = undefined;',
            '    safeString (obj: any, key: any, defaultValue: string = undefined): string { return obj[key]; }',
            '}',
            '',
        ].join('\n'),
    };
    const emit = (body: string) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h60r03-'));
        const venue = [ "import Exchange from '../base/Exchange.js';", "import { ArrayCache } from '../base/ws/Cache.js';", 'export default class venue extends Exchange {', body, '}', '' ].join('\n');
        for (const [ rel, text ] of Object.entries({ ...FILES, 'ts/src/pro/venue.ts': venue })) {
            fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
            fs.writeFileSync(path.join(root, rel), text);
        }
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        const out = t.transpileRustByPath(path.join(root, 'ts/src/pro/venue.ts')).content;
        fs.rmSync(root, { recursive: true, force: true });
        return out;
    };
    const method = (inner: string) => [ '    handle (message: Dict, id: string) {', '        if (this.orders === undefined) {', '            this.orders = new ArrayCache (10);', '        }', inner, '    }' ].join('\n');

    test('positive: a counter index reads the row off the field', () => {
        const out = emit(method([
            '        for (let i = 0; i < this.orders.length; i++) {',
            '            const previous = this.orders[i];',
            "            if (this.safeString (previous, 'id') === id) {",
            '                return;',
            '            }',
            '        }',
        ].join('\n')));
        expect(out).toContain('previous: Value = CacheSlot::row(&self.orders, i);');
        expect(out).not.toContain('get_value(&Value::from(&self.orders)');
    });
    test('positive: a literal index and an arithmetic index read the row', () => {
        const out = emit(method([
            '        const length = this.orders.length;',
            '        const first = this.orders[0];',
            '        const last = this.orders[length - 1];',
            "        this.options['a'] = this.safeString (first, 'id');",
            "        this.options['b'] = this.safeString (last, 'id');",
        ].join('\n')));
        expect(out).toContain('first: Value = CacheSlot::row(&self.orders, 0);');
        expect(out).toMatch(/last: Value = CacheSlot::row\(&self\.orders, \(?length - 1\)?\);/);
        expect(out).not.toContain('get_value(&Value::from(&self.orders)');
    });
    test('negative: a string key keeps the boxed read', () => {
        const out = emit(method("        const row = this.orders[id];\n        this.options['a'] = this.safeString (row, 'id');"));
        expect(out).not.toContain('CacheSlot::row(');
    });
    test('negative: a row mutated by the next statement keeps the text the write-back pass binds', () => {
        const out = emit(method("        const row = this.orders[0];\n        row['seen'] = true;\n        this.options['a'] = this.safeString (row, 'id');"));
        expect(out).not.toContain('CacheSlot::row(');
    });
    test('negative: an untyped local indexed the same way keeps get_value', () => {
        const out = emit(method("        const rows = message['rows'];\n        const row = rows[0];\n        this.options['a'] = this.safeString (row, 'id');"));
        expect(out).not.toContain('CacheSlot::row(');
    });
    test('negative: an index write is not a row read', () => {
        const out = emit(method("        this.orders[0] = message;"));
        expect(out).not.toContain('CacheSlot::row(');
    });
});
