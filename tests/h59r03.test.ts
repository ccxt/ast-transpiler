import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

jest.setTimeout(120000);
const transpiler = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
const BASE: Record<string, string> = {
    "ts/src/base/ws/OrderBook.ts": "export class WsOrderBook {\n    cache: any[] = [];\n    constructor (snapshot: any = {}, depth: any = undefined) {}\n    limit () { return this; }\n    reset (snapshot: any = {}) {}\n}\n",
    "ts/src/base/ws/Cache.ts": "export class ArrayCache {\n    constructor (maxSize: any = undefined) {}\n    append (item: any) {}\n    getLimit (symbol: any, limit: any): any { return limit; }\n}\n",
    "ts/src/base/ws/Client.ts": "export default class Client {\n    resolve (result: any, messageHash: string): any { return result; }\n}\n",
    "ts/src/base/Exchange.ts": "import { WsOrderBook } from './ws/OrderBook.js';\nimport { ArrayCache } from './ws/Cache.js';\nexport interface Dictionary<T> { [key: string]: T }\nexport type Int = number | undefined;\nexport default class Exchange {\n    orderbooks: Dictionary<WsOrderBook> = {};\n    trades: Dictionary<ArrayCache> = {};\n    newUpdates: boolean = true;\n    safeString (obj: any, key: any, defaultValue: string = undefined): string { return obj[key]; }\n    async watch (url: string, messageHash: string, message: any = undefined, subscribeHash: any = undefined, subscription: any = undefined): Promise<any> { return undefined; }\n    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n    filterBySinceLimit (array: object[] | undefined, since: Int = undefined, limit: Int = undefined, tail = false): any[] {\n        return [];\n    }\n    cleanUnsubscription (client: any, subHash: string, unsubHash: string) {\n        client.resolve (true, unsubHash);\n    }\n}\n"
};
const VENUE: string = "import Exchange from '../base/Exchange.js';\nimport Client from '../base/ws/Client.js';\nimport { ArrayCache } from '../base/ws/Cache.js';\nexport default class venue extends Exchange {\n    async watchCandles (symbol: string, limit: any = undefined) {\n        const messageHash = 'candles:' + symbol + ':1m';\n        const [ s, tf, candles ] = await this.watch ('wss://x', messageHash, {}, messageHash);\n        let limitResolved = limit;\n        if (this.newUpdates) {\n            limitResolved = candles.getLimit (s, limit);\n        }\n        return this.filterBySinceLimit (candles, undefined, limitResolved, true);\n    }\n    handleOHLCV (client: Client, message: any) {\n        const symbol = this.safeString (message, 's');\n        const stored = new ArrayCache (10);\n        client.resolve ([ symbol, '1m', stored ], 'candles:' + symbol + ':1m');\n    }\n    handleUnsubscription (client: Client, message: any) {\n        const hash = this.safeString (message, 'h');\n        this.cleanUnsubscription (client, hash, 'unsubscribe:' + hash);\n        client.resolve (true, hash);\n    }\n    handleMessage (client: Client, message: any) {\n        this.handleOHLCV (client, message);\n        this.handleUnsubscription (client, message);\n    }\n}\n";
const MARKER = "        client.resolve ([ symbol, '1m', stored ], 'candles:' + symbol + ':1m');\n";
const emit = (extra: string): string => {
    const root = fs.mkdtempSync (path.join (os.tmpdir (), 'astfx-rs-h59r03-'));
    const files: Record<string, string> = { ...BASE, 'ts/src/pro/venue.ts': VENUE.replace (MARKER, MARKER + extra) };
    for (const [ rel, text ] of Object.entries (files)) {
        fs.mkdirSync (path.dirname (path.join (root, rel)), { recursive: true });
        fs.writeFileSync (path.join (root, rel), text);
    }
    const out = transpiler.transpileRustByPath (path.join (root, 'ts/src/pro/venue.ts')).content;
    fs.rmSync (root, { recursive: true, force: true });
    return out;
};
const HASH = "'candles:' + symbol + ':1m'";

describe('a watch tuple reads a settled list natively whatever built the list', () => {
    test('positive: a non-literal list settle under the same hash still reads Vec elements', () => {
        const out = emit (`        const rows = this.filterBySinceLimit ([], undefined, 1, true);\n        client.resolve (rows, ${HASH});\n`);
        expect (out).toContain ('let stfcandlesVariable: Vec<Value> = ');
        expect (out).toContain ('stfcandlesVariable.get(0).cloned().unwrap_or(Value::Null)');
        expect (out).not.toMatch (/get_value\(&stfcandlesVariable/);
    });
    test('positive: a plain map settle (no element at any index) keeps the list read', () => {
        const out = emit (`        const plain: Dict = { 'a': 1 };\n        client.resolve (plain, ${HASH});\n`);
        expect (out).toContain ('let stfcandlesVariable: Vec<Value> = ');
        expect (out).not.toMatch (/get_value\(&stfcandlesVariable/);
    });
    test('negative: a raw message settle (any kind) keeps the boxed read', () => {
        const out = emit (`        client.resolve (message, ${HASH});\n`);
        expect (out).toMatch (/get_value\(&stfcandlesVariable, &Value::Int\(0\)\)/);
    });
    test('negative: a cache settled whole (indexable marker) keeps the boxed read', () => {
        const out = emit (`        client.resolve (stored, ${HASH});\n`);
        expect (out).toMatch (/get_value\(&stfcandlesVariable, &Value::Int\(0\)\)/);
    });
    test('negative: an untyped value read off the message keeps the boxed read', () => {
        const out = emit (`        client.resolve (message['data'], ${HASH});\n`);
        expect (out).toMatch (/get_value\(&stfcandlesVariable, &Value::Int\(2\)\)/);
    });
});
