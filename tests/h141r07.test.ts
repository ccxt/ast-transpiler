import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H141-R07: test-tier concrete Map/Vec/OrderBook/Cache indexing', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h141r07-'));
        try {
            for (const [ rel, body ] of Object.entries(files)) {
                const full = path.join(root, rel);
                fs.mkdirSync(path.dirname(full), { recursive: true });
                fs.writeFileSync(full, body);
            }
            const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            if (enableFlag) {
                (t.rustTranspiler as any).rustTestNativeHelpers = true;
            }
            return t.transpileRustByPath(path.join(root, target)).content;
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    const stubs = 'export interface Dict { [key: string]: any }\n'
        + 'export interface OrderBookSide { length: number; [i: number]: any[]; }\n'
        + 'export class OrderBook { bids: OrderBookSide = [] as any; asks: OrderBookSide = [] as any; constructor (s: any = undefined) {} }\n'
        + 'export class ArrayCacheBySymbolBySide {\n'
        + '    length: number = 0;\n'
        + '    hashmap: any = {};\n'
        + '    constructor (maxSize: any = undefined) {}\n'
        + '    append (item: any): void {}\n'
        + '}\n';

    test('literal map and array index chains emit concrete as_map/as_array gets without get_value', () => {
        const ts = `
            function check(extended: any) {
                const a = extended['a'];
                const b0 = extended['b'][0];
                const c0 = extended['c'][0]['test1'];
                return [ a, b0, c0 ];
            }
        `;
        const out = run({ 'ts/src/test/base/test.h141r07.ts': ts }, 'ts/src/test/base/test.h141r07.ts', true);
        expect(out).not.toContain('get_value(');
        expect(out).toContain('extended.as_map().and_then(|__m| __m.get("a")).cloned().unwrap_or(Value::Null)');
        expect(out).toContain('extended.as_map().and_then(|__m| __m.get("b")).cloned().unwrap_or(Value::Null).as_array().and_then(|__arr| __arr.get(0)).cloned().unwrap_or(Value::Null)');
        expect(out).toContain('.as_array().and_then(|__arr| __arr.get(0)).cloned().unwrap_or(Value::Null).as_map().and_then(|__m| __m.get("test1")).cloned().unwrap_or(Value::Null)');
    });

    test('dynamic string key, i64 loop counter, numeric index, and length-1 emit concrete map/array lookups', () => {
        const ts = `
            function scan(dict: any, keys: any, items: any) {
                let last = items[items.length - 1];
                for (let i = 0; i < items.length; i++) {
                    const row = items[i];
                    const nextI = i + 1;
                    const nextRow = items[nextI];
                    const k = keys[i];
                    const v = dict[k];
                    last = v;
                }
                return last;
            }
        `;
        const out = run({ 'ts/src/test/base/test.h141r07.ts': ts }, 'ts/src/test/base/test.h141r07.ts', true);
        expect(out).not.toContain('get_value(');
        expect(out).toContain('items.as_array().and_then(|__arr| __arr.len().checked_sub(1).and_then(|__i| __arr.get(__i)).cloned()).unwrap_or(Value::Null)');
        expect(out).toContain('usize::try_from(i).ok().and_then(|__i| __arr.get(__i))');
        expect(out).toContain('nextI.as_i64().and_then(|__i| usize::try_from(__i).ok()).and_then(|__i| __arr.get(__i))');
        expect(out).toContain('dict.as_map().and_then(|__m| k.as_str().and_then(|__k| __m.get(__k)).cloned()).unwrap_or(Value::Null)');
    });

    test('OrderBook fields and OrderBookSide levels emit book_field and Side::of().level', () => {
        const ts = `
            import { OrderBook } from '../../../stubs.js';
            function checkBook() {
                const ob = new OrderBook({});
                const bids = ob['bids'];
                const top = ob['bids'][0];
                return [ bids, top ];
            }
        `;
        const out = run({
            'ts/src/stubs.ts': stubs,
            'ts/src/pro/test/base/test.orderBook.ts': ts,
        }, 'ts/src/pro/test/base/test.orderBook.ts', true);
        expect(out).not.toContain('get_value(');
        expect(out).toContain('ob.book_field("bids")');
        expect(out).toContain('ccxt::pro::order_book::Side::of(ob.book_field("bids")).level(&Value::Int(0))');
    });

    test('ArrayCache row indexing emits concrete Cache::row(i) without Value::from boxing', () => {
        const ts = `
            import { ArrayCacheBySymbolBySide } from '../../../base/ws/Cache.js';
            function checkCache() {
                const cache = new ArrayCacheBySymbolBySide();
                cache.append({ 'symbol': 'BTC/USDT' });
                const sym = cache[0]['symbol'];
                return sym;
            }
        `;
        const out = run({
            'ts/src/base/ws/Cache.ts': stubs,
            'ts/src/pro/test/base/test.cache.ts': ts,
        }, 'ts/src/pro/test/base/test.cache.ts', true);
        expect(out).not.toContain('get_value(');
        expect(out).toContain('cache.row(0).as_map().and_then(|__m| __m.get("symbol")).cloned().unwrap_or(Value::Null)');
    });

    test('negative: disabled flag preserves legacy get_value emission on test sources', () => {
        const ts = `
            function check(extended: any) {
                return extended['a'];
            }
        `;
        const out = run({ 'ts/src/test/base/test.h141r07.ts': ts }, 'ts/src/test/base/test.h141r07.ts', false);
        expect(out).toContain('get_value(&extended, &Value::Str("a".into()))');
    });

    test('negative: non-test library sources do not trigger test-tier fallback', () => {
        const ts = `
            function check(extended: any) {
                return extended['a'];
            }
        `;
        const out = run({ 'ts/src/binance.ts': ts }, 'ts/src/binance.ts', true);
        expect(out).toContain('crate::value::get_value_k(&extended, "a")');
        expect(out).not.toContain('.as_map()');
    });
});
