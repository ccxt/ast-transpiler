import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// `const m = this.safeDict (this.ohlcvs, symbol); const stored = m[timeframe];`: the entry is read from the shelf's inner map as an optional cache.
describe('rust ws cache entry read through a local bound to a shelf inner map', () => {
    const FILES: Record<string, string> = {
        'ts/src/base/ws/Cache.ts': 'export class ArrayCache {\n    constructor (maxSize: any = undefined) {}\n    append (item: any) {}\n}\nexport class ArrayCacheByTimestamp extends ArrayCache {}\n',
        'ts/src/base/ws/Client.ts': 'export default class Client {\n    resolve (result: any, messageHash: string): any { return result; }\n}\n',
        'ts/src/base/Exchange.ts': [
            "import { ArrayCacheByTimestamp } from './ws/Cache.js';",
            'export interface Dictionary<T> { [key: string]: T }',
            'export interface Dict { [key: string]: any }',
            'export default class Exchange {',
            '    options: Dict = {};',
            '    ohlcvs: Dictionary<Dictionary<ArrayCacheByTimestamp>>;',
            '    safeDict (obj: any, key: any, defaultValue: any = undefined): any { return obj[key]; }',
            '    safeInteger (obj: any, key: any, defaultValue: number = undefined): number { return obj[key]; }',
            '    refresh (): void { this.options = {}; }',
            '    strip (text: string): string { return text.trim (); }',
            '}',
            '',
        ].join('\n'),
    };
    const emit = (body: string) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h59r01-'));
        const venue = [ "import Exchange from '../base/Exchange.js';", "import Client from '../base/ws/Client.js';", "import { ArrayCacheByTimestamp } from '../base/ws/Cache.js';", 'export default class venue extends Exchange {', body, '}', '' ].join('\n');
        for (const [ rel, text ] of Object.entries({ ...FILES, 'ts/src/pro/venue.ts': venue })) {
            fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
            fs.writeFileSync(path.join(root, rel), text);
        }
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        const out = t.transpileRustByPath(path.join(root, 'ts/src/pro/venue.ts')).content;
        fs.rmSync(root, { recursive: true, force: true });
        return out;
    };
    const loop = (pre: string, inner: string) => [
        '    update (client: Client, symbol: string, delta: Dict) {',
        '        const bySymbol = this.safeDict (this.ohlcvs, symbol);',
        '        if (bySymbol === undefined) {',
        '            return;',
        '        }',
        pre,
        '        const timeframes = Object.keys (bySymbol);',
        '        for (let i = 0; i < timeframes.length; i++) {',
        '            const timeframe = timeframes[i];',
        '            const stored: ArrayCacheByTimestamp = bySymbol[timeframe];',
        '            const length = stored.length;',
        inner,
        '            if (length > 0) {',
        "                stored.append ([ this.safeInteger (delta, 't', 0) ]);",
        '            }',
        "            client.resolve (stored, 'ohlcv');",
        '        }',
        '    }',
    ].join('\n');
    const TYPED = 'stored: Option<crate::pro::cache::Cache> = self.ohlcvs.shelf_text(&symbol).at(&timeframe)';

    test('the entry is an optional cache and its length is the cache size', () => {
        const out = emit(loop('', ''));
        expect(out).toContain(TYPED);
        expect(out).toContain('CacheSlot::size(&stored)');
        expect(out).not.toContain('get_array_length(');
    });
    test('a call of a method that never names `this` keeps the typed read', () => {
        const out = emit(loop("        const text = this.strip ('a');", ''));
        expect(out).toContain(TYPED);
    });
    test('negative: a venue call after the binding keeps the boxed read', () => {
        const out = emit(loop('', '            this.refresh ();'));
        expect(out).not.toContain(TYPED);
        expect(out).toContain('get_array_length(&stored)');
    });
    test('negative: a second use of the shelf field keeps the boxed read', () => {
        const out = emit(loop('        const again = this.safeDict (this.ohlcvs, symbol);', ''));
        expect(out).not.toContain(TYPED);
    });
    test('negative: a reassigned map local keeps the boxed read', () => {
        const out = emit(loop('', '').replace('const bySymbol', 'let bySymbol').replace('        const timeframes', '        bySymbol = delta;\n        const timeframes'));
        expect(out).not.toContain(TYPED);
    });
    test('negative: a map local bound to a plain dict read keeps the boxed read', () => {
        const out = emit(loop('', '').replace('this.safeDict (this.ohlcvs, symbol)', "this.safeDict (this.options, 'k')"));
        expect(out).not.toContain(TYPED);
        expect(out).not.toContain('CacheSlot::size(&stored)');
    });
});
