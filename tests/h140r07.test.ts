import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H140-R07: test-tier concrete Vec / Side / Dict native emission', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h140r07-'));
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

    const exchangeStub = 'export interface Dict { [key: string]: any }\n'
        + 'export interface OrderBookSide { length: number; [i: number]: any[]; }\n'
        + 'export interface OrderBook { bids: OrderBookSide; asks: OrderBookSide; }\n'
        + 'export default class Exchange {\n'
        + '    options: Dict = {};\n'
        + '    has: Dict = {};\n'
        + '    symbols: string[] = [];\n'
        + '    inArray (x: any, a: any): boolean { return false; }\n'
        + '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n'
        + '    safeList (o: any, k: any, d: any = undefined): any { return o; }\n'
        + '    clone (o: any): any { return o; }\n'
        + '}\n';

    const cacheStub = 'export class ArrayCache {\n'
        + '    length: number = 0;\n'
        + '    hashmap: any = {};\n'
        + '    constructor (maxSize: any = undefined) {}\n'
        + '    append (item: any): void {}\n'
        + '}\n'
        + 'export class ArrayCacheBySymbolById extends ArrayCache {}\n';

    test('test-tier array literal pushed and passed to exchange/free helpers types as Vec<Value> without append_to_array', () => {
        const testFile = "import Exchange from '../../base/Exchange.js';\n"
            + 'function check (exchange: Exchange, helper: any, items: any) {\n'
            + '    const collected: string[] = [];\n'
            + '    for (let i = 0; i < items.length; i++) {\n'
            + '        if (!exchange.inArray (items[i], collected)) {\n'
            + '            collected.push (items[i]);\n'
            + '        }\n'
            + '    }\n'
            + '    helper.assertStructure (exchange, collected);\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/Exchange/test.vec.ts': testFile };
        const on = run(files, 'ts/src/test/Exchange/test.vec.ts', true);
        const off = run(files, 'ts/src/test/Exchange/test.vec.ts', false);
        expect(on).toContain('let mut collected: Vec<Value> = Vec::new();');
        expect(on).toContain('collected.push(');
        expect(on).toContain('Value::from(collected.clone())');
        expect(on).toContain('Value::from(collected)');
        expect(on).not.toContain('append_to_array(');
        expect(off).toContain('append_to_array(');
    });

    test('test-tier Object.keys local pushed to and class array field emit Vec<Value> without append_to_array or object_keys', () => {
        const testFile = "import Exchange from '../base/Exchange.js';\n"
            + 'class Runner {\n'
            + '    onlySpecificTests: string[] = [];\n'
            + '    checkedPublicTests: any = {};\n'
            + '    addTest (exchange: Exchange, name: string) {\n'
            + '        this.onlySpecificTests.push (name);\n'
            + '        const props = Object.keys (exchange.has);\n'
            + "        props.push ('loadMarkets');\n"
            + '        this.checkedPublicTests[name] = true;\n'
            + '        return exchange.inArray (name, this.onlySpecificTests) && exchange.inArray (name, props);\n'
            + '    }\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/tests.ts': testFile };
        const on = run(files, 'ts/src/test/tests.ts', true);
        const off = run(files, 'ts/src/test/tests.ts', false);
        expect(on).toContain('pub onlySpecificTests: Vec<Value>,');
        expect(on).toContain('onlySpecificTests: Vec::new(),');
        expect(on).toContain('self.onlySpecificTests.push(');
        expect(on).toContain('Value::from(self.onlySpecificTests.clone())');
        expect(on).toContain('let mut props: Vec<Value> = exchange.has.as_map().into_iter().flat_map(indexmap::IndexMap::keys).cloned().map(Value::from).collect();');
        expect(on).toContain('props.push(Value::Str("loadMarkets"');
        expect(on).toContain('if let Value::Dict(__d) = &mut self.checkedPublicTests { std::sync::Arc::make_mut(__d).insert(ccxt::runtime::stringify_param(&name), Value::Bool(true)); }');
        expect(on).not.toContain('append_to_array(');
        expect(on).not.toContain('object_keys(');
        expect(on).not.toContain('add_element_to_object(');
        expect(off).toContain('append_to_array(');
        expect(off).toContain('object_keys(');
        expect(off).toContain('add_element_to_object(');
    });

    test('test-tier dict writes (options, nested, cloned, self-read) emit native IndexMap inserts without add_element_to_object', () => {
        const testFile = "import Exchange from '../../base/Exchange.js';\n"
            + 'function baseWrites () {\n'
            + '    const exchange = new Exchange ();\n'
            + "    exchange.options['defaultType'] = undefined;\n"
            + "    const opts: any = { 'options': {} };\n"
            + "    opts['options']['sandbox'] = true;\n"
            + '    const ex2 = new Exchange (opts);\n'
            + "    opts['options']['sandbox'] = false;\n"
            + '    const ex3 = new Exchange (opts);\n'
            + "    const cloned = exchange.clone ({ 'a': 1 });\n"
            + "    cloned['b'] = cloned['a'];\n"
            + '    return [ ex2, ex3, cloned ];\n'
            + '}\n'
            + 'function paramExchangeWrite (exchange: Exchange) {\n'
            + "    exchange.options['uta'] = false;\n"
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/base/test.writes.ts': testFile };
        const on = run(files, 'ts/src/test/base/test.writes.ts', true);
        const off = run(files, 'ts/src/test/base/test.writes.ts', false);
        expect(on).toContain('std::sync::Arc::make_mut(&mut exchange.options).insert("defaultType".to_string(), Value::Null)');
        expect(on).toContain('if let Value::Dict(__h0) = &mut opts { if let Some(Value::Dict(__h1)) = std::sync::Arc::make_mut(__h0).get_mut("options") { std::sync::Arc::make_mut(__h1).insert("sandbox".to_string(), Value::Bool(true)); } }');
        expect(on).toContain('if let Value::Dict(__h0) = &mut exchange { if let Some(Value::Dict(__h1)) = std::sync::Arc::make_mut(__h0).get_mut("options") { std::sync::Arc::make_mut(__h1).insert("uta".to_string(), Value::Bool(false)); } }');
        expect(on).toContain('if let Value::Dict(__d) = &mut cloned { std::sync::Arc::make_mut(__d).insert("b".to_string(), __be_tmp); }');
        expect(on).not.toContain('add_element_to_object(');
        expect(off).toContain('add_element_to_object(');
    });

    test('test-tier Cache, OrderBookSide, and list lengths emit native size()/length()/len() without get_array_length', () => {
        const testFile = "import { ArrayCache } from '../../../base/ws/Cache.js';\n"
            + "import type { OrderBook } from '../../../base/Exchange.js';\n"
            + 'function checkLengths (book: OrderBook, list: any) {\n'
            + '    const cache = new ArrayCache (10);\n'
            + "    cache.append ({ 'id': '1' });\n"
            + '    const cacheLen = cache.length;\n'
            + "    const bids = book['bids'];\n"
            + '    const bidsLen = bids.length;\n'
            + '    const first = bids[0];\n'
            + "    const inlineLen = book['asks'].length;\n"
            + '    const listLen = list.length;\n'
            + '    return [ cacheLen, bidsLen, first, inlineLen, listLen ];\n'
            + '}\n';
        const files = {
            'ts/src/base/Exchange.ts': exchangeStub,
            'ts/src/base/ws/Cache.ts': cacheStub,
            'ts/src/pro/test/base/test.lengths.ts': testFile,
        };
        const on = run(files, 'ts/src/pro/test/base/test.lengths.ts', true);
        const off = run(files, 'ts/src/pro/test/base/test.lengths.ts', false);
        expect(on).toContain('cache.size()');
        expect(on).toContain('let mut bids: ccxt::pro::order_book::Side = ccxt::pro::order_book::Side::of(');
        expect(on).toContain('bids.length()');
        expect(on).toContain('bids.level(');
        expect(on).toContain('ccxt::pro::order_book::Side::of(');
        expect(on).toContain('list.len() as i64');
        expect(on).not.toContain('get_array_length(');
        expect(off).toContain('get_array_length(');
    });

    test('test-tier Object.keys on Cache.hashmap assigned to Vec local emits direct .keys() without .as_map()', () => {
        const testFile = "import { ArrayCacheBySymbolById } from '../../../base/ws/Cache.js';\n"
            + 'function checkCacheHashmapKeys () {\n'
            + '    const cache = new ArrayCacheBySymbolById (3);\n'
            + "    cache.append ({ 'symbol': 'BTC/USDT', 'id': '1' });\n"
            + '    const bucketKeys = Object.keys (cache.hashmap);\n'
            + '    return bucketKeys.length;\n'
            + '}\n';
        const files = {
            'ts/src/base/Exchange.ts': exchangeStub,
            'ts/src/base/ws/Cache.ts': cacheStub,
            'ts/src/pro/test/base/test.cacheKeys.ts': testFile,
        };
        const on = run(files, 'ts/src/pro/test/base/test.cacheKeys.ts', true);
        expect(on).toContain('let mut bucketKeys: Vec<Value> = cache.hashmap().keys().cloned().map(Value::from).collect();');
        expect(on).not.toContain('hashmap()).as_map()');
        expect(on).not.toContain('object_keys(');
    });

    test('test-tier Object.keys on typed bearer and plain Value dicts emits native keys without object_keys', () => {
        const testFile = "import Exchange from '../../base/Exchange.js';\n"
            + 'function checkKeys (exchange: Exchange, entry: any) {\n'
            + "    const literal = { 'a': 1, 'b': 2 };\n"
            + '    const k1 = Object.keys (literal);\n'
            + '    const k2 = Object.keys (entry);\n'
            + '    return [ k1, k2 ];\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/Exchange/test.keys.ts': testFile };
        const on = run(files, 'ts/src/test/Exchange/test.keys.ts', true);
        const off = run(files, 'ts/src/test/Exchange/test.keys.ts', false);
        expect(on).toContain('literal.keys().cloned().map(Value::from).collect()');
        expect(on).toContain('entry.as_map().into_iter().flat_map(indexmap::IndexMap::keys).cloned().map(Value::from).collect()');
        expect(on).not.toContain('object_keys(');
        expect(off).toContain('object_keys(');
    });

    test('negative: library venue code is unaffected by rustTestNativeHelpers flag', () => {
        const venueFile = "import Exchange from './base/Exchange.js';\n"
            + 'export default class demo extends Exchange {\n'
            + '    demoFn (x: any, helper: any) {\n'
            + '        const out: any[] = [];\n'
            + '        out.push (x);\n'
            + '        helper.accept (out);\n'
            + '        return x.length;\n'
            + '    }\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/demo.ts': venueFile };
        const on = run(files, 'ts/src/demo.ts', true);
        const off = run(files, 'ts/src/demo.ts', false);
        expect(on).toBe(off);
    });
});
