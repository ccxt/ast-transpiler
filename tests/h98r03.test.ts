import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// a pro read of the ws cache `hashmap` snapshot (a typed `Dict`) reads the symbol bucket off the map
const cache = 'class ArrayCache extends Array {\n    hashmap: any = {};\n    constructor (n: number = undefined) {\n        super ();\n    }\n    append (x: any) {}\n}\nexport { ArrayCache };\n';
const base = "import { ArrayCache } from './ws/Cache.js';\n" + 'export interface Dict { [key: string]: any }\nexport type Str = string | undefined;\n' +
    'export default class Exchange {\n    orders: ArrayCache | undefined = undefined;\n' +
    '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n' +
    '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n' +
    '    hold (x: any): any { return x; }\n}\n';
const venue = "import Exchange from '../base/Exchange.js';\nimport type { Dict, Str } from '../base/Exchange.js';\n" +
    'export default class venue extends Exchange {\n' +
    "    handleOrder (client: any, message: Dict) {\n        const symbol = this.safeString (message, 's');\n        const id = this.safeString (message, 'i');\n" +
    "        const cachedOrders = this.orders;\n        const bucket = this.safeDict (cachedOrders.hashmap, symbol, {});\n        const previous = this.safeDict (bucket, id);\n        return (previous !== undefined) ? this.safeString (previous, 'px') : undefined;\n    }\n" +
    "    handleTernary (client: any, message: Dict) {\n        const symbol = this.safeString (message, 's');\n        const id = this.safeString (message, 'i');\n" +
    "        const cachedOrders = this.orders;\n        const bucketT = this.safeDict (cachedOrders.hashmap, symbol, {});\n        const prior = (id === undefined) ? undefined : this.safeDict (bucketT, id);\n        return (prior !== undefined) ? this.safeString (prior, 'px') : undefined;\n    }\n" +
    "    handleWrite (client: any, message: Dict) {\n        const symbol = this.safeString (message, 's');\n        const id = this.safeString (message, 'i');\n        const cachedOrders = this.orders;\n" +
    "        const written = this.safeDict (cachedOrders.hashmap, symbol, {});\n        written['x'] = 1;\n        const fromWritten = this.safeDict (written, id);\n        return (fromWritten !== undefined) ? this.safeString (fromWritten, 'px') : undefined;\n    }\n" +
    "    handleMarker (client: any, message: Dict) {\n        const id = this.safeString (message, 'i');\n        const subs = this.safeDict (client.subscriptions, 'orders', {});\n" +
    "        const fromMarker = this.safeDict (subs, id);\n        return (fromMarker !== undefined) ? this.safeString (fromMarker, 'px') : undefined;\n    }\n" +
    "    handleBoxedKey (client: any, message: Dict) {\n        const symbol = this.safeString (message, 's');\n        const cachedOrders = this.orders;\n" +
    "        const bucketB = this.safeDict (cachedOrders.hashmap, symbol, {});\n        const fromBoxed = this.safeDict (bucketB, this.hold (symbol));\n        return (fromBoxed !== undefined) ? this.safeString (fromBoxed, 'px') : undefined;\n    }\n" +
    "    handleDefaulted (client: any, message: Dict) {\n        const symbol = this.safeString (message, 's');\n        const id = this.safeString (message, 'i');\n        const cachedOrders = this.orders;\n" +
    "        const bucketD = this.safeDict (cachedOrders.hashmap, symbol, {});\n        const fromDefault = this.safeDict (bucketD, id, { 'a': 1 });\n        return this.safeString (fromDefault, 'px');\n    }\n" +
    "    handleCase (client: any, message: Dict) {\n        const symbol = this.safeString (message, 's');\n        const raw = this.safeString (message, 'i', '');\n        const lower = raw.toLowerCase ();\n        const cachedOrders = this.orders;\n" +
    "        const bucketC = this.safeDict (cachedOrders.hashmap, symbol, {});\n        const fromCase = this.safeDict (bucketC, lower);\n        return (fromCase !== undefined) ? this.safeString (fromCase, 'px') : undefined;\n    }\n" +
    '}\n';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('rust pro: an optional row of a read-only ws cache bucket is read off the typed map', () => {
    let output = '';
    let root = '';
    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h98r03-'));
        fs.mkdirSync (path.join (root, 'ts', 'src', 'base', 'ws'), { recursive: true });
        fs.mkdirSync (path.join (root, 'ts', 'src', 'pro'), { recursive: true });
        fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'Exchange.ts'), base);
        fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'ws', 'Cache.ts'), cache);
        fs.writeFileSync (path.join (root, 'ts', 'src', 'pro', 'venue.ts'), venue);
        const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        output = t.transpileRustByPath (path.join (root, 'ts', 'src', 'pro', 'venue.ts')).content;
        if (process.env.H98R03_DUMP) fs.writeFileSync (process.env.H98R03_DUMP, output);
    });
    afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
    const line = (name: string): string => output.split ('\n').find ((l) => new RegExp ('let (mut )?' + name + '\\b').test (l)) ?? '';

    test ('positive: a keyed row of the bucket is a native map read (fails on the base printer)', () => {
        expect (line ('previous')).toContain ('previous: Option<crate::value::Dict> = (if let Some(Value::Dict(__m)) = bucket.get(id.as_deref().unwrap_or("null")) { Some(std::sync::Arc::clone(__m)) } else { None })');
    });
    test ('positive: the ternary arm reads the bucket natively (fails on the base printer)', () => {
        expect (line ('prior')).toContain ('{ None } else { (if let Some(Value::Dict(__m)) = bucketT.get(id.as_deref().unwrap_or("null")) { Some(std::sync::Arc::clone(__m)) } else { None }) }');
    });
    test ('positive: a lower-cased String key reads the bucket natively (fails on the base printer)', () => {
        expect (line ('fromCase')).toContain ('(if let Some(Value::Dict(__m)) = bucketC.get(lower.as_str()) { Some(std::sync::Arc::clone(__m)) } else { None })');
    });
    test ('negative: a bucket that is written keeps the reader', () => {
        expect (line ('fromWritten')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('negative: a map read off the client subscriptions keeps the reader', () => {
        expect (line ('fromMarker')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('negative: a boxed key keeps the reader', () => {
        expect (line ('fromBoxed')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('negative: a non-empty default keeps the reader', () => {
        expect (line ('fromDefault')).not.toContain ('if let Some(Value::Dict(__m))');
    });
});
