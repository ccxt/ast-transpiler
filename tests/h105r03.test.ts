import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H105-R03 native Dict initializers without into_dict', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string, typedUnified: string[] = []): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h105r03-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (root, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: { typedUnified, parser: { NUM_LINES_END_FILE: 0 } } });
            t.transpileRustByPath (path.join (root, 'base', 'Exchange.ts'));
            return t.transpileRustByPath (path.join (root, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseTypes =
        'export interface Dict { [key: string]: any }\n' +
        'export type List = any[];\n' +
        'export type Str = string | undefined;\n' +
        'export type Strings = string[] | undefined;\n' +
        'export interface MarketInterface { id: string; symbol: string; [key: string]: any }\n' +
        'export type Market = MarketInterface | undefined;\n' +
        'export interface Order { id: Str; [key: string]: any }\n' +
        'export interface Ticker { symbol: Str; [key: string]: any }\n';

    const baseExchange =
        "import type { Dict, List, Str, Strings, Market, MarketInterface, Order, Ticker } from './types.js';\n" +
        "export type { Dict, List, Str, Strings, Market, MarketInterface, Order, Ticker } from './types.js';\n" +
        'export default class Exchange {\n' +
        '    options: Dict = {};\n' +
        '    orders: any = undefined;\n' +
        '    markets: Dict = {};\n' +
        '    newUpdates: boolean = true;\n' +
        '    market (symbol: string): MarketInterface { return undefined; }\n' +
        '    safeMarket (id: Str = undefined, market: Market = undefined, delim: Str = undefined): MarketInterface { return market; }\n' +
        '    safeString (o: any, k: any, d: any = undefined): Str { return undefined; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): Dict { return {}; }\n' +
        '    safeList (o: any, k: any, d: any = undefined): List { return []; }\n' +
        '    safeValue (o: any, k: any, d: any = undefined): any { return undefined; }\n' +
        '    parseJson (s: any): any { return undefined; }\n' +
        '    async watch (url: any, hash: any, msg: any = undefined, sub: any = undefined, s: any = undefined): Promise<any> { return undefined; }\n' +
        '    async watchMultiple (url: any, hashes: any, msg: any = undefined, sub: any = undefined, s: any = undefined): Promise<any> { return undefined; }\n' +
        '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
        '}\n';

    test ('positive: watchMultiple bound to a Dict local uses watch_multiple_dict with zero into_dict', () => {
        const pro =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    handleTicker (client: any, message: any) {\n' +
            '        const ticker: Dict = { "symbol": "BTC/USDT" };\n' +
            '        client.resolve (ticker, "ticker:BTC/USDT");\n' +
            '    }\n' +
            '    async watchTickers (params: Dict = {}): Promise<Dict> {\n' +
            '        const messageHashes = [ "ticker:BTC/USDT" ];\n' +
            '        const newTicker = await this.watchMultiple ("wss://ex", messageHashes, {}, messageHashes);\n' +
            '        const sym = this.safeString (newTicker, "symbol");\n' +
            '        const bid = this.safeString (newTicker, "bid");\n' +
            '        return { "symbol": sym, "bid": bid };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/types.ts': baseTypes, 'base/Exchange.ts': baseExchange, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('self.watch_multiple_dict(');
        expect (out).not.toContain ('.into_dict()');
    });

    test ('positive: parseJson and safeValue on this.options or plain Value map avoid into_dict without stray borrow', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            "import type { Dict } from './base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    inspect (method: any, raw: string): Dict {\n' +
            '        const opts = this.safeValue (this.options, method, {});\n' +
            '        const parsed = this.parseJson (raw);\n' +
            '        const markets = this.markets;\n' +
            '        const symbols = Object.keys (markets);\n' +
            '        const symbolId: string = symbols[0];\n' +
            '        const candidate = this.safeValue (markets, symbolId);\n' +
            '        const a = this.safeString (opts, "a");\n' +
            '        const b = this.safeString (parsed, "b");\n' +
            '        const c = this.safeString (candidate, "c");\n' +
            '        return { "a": a, "b": b, "c": c };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/types.ts': baseTypes, 'base/Exchange.ts': baseExchange, 'demo.ts': venue }, 'demo.ts');
        expect (out).toContain ('self.options.get(__k)');
        expect (out).toContain ('if let Value::Dict(__m) = self.parseJson(');
        expect (out).toContain ('and_then(|__k| markets.as_map().and_then(|__d| __d.get(__k)))');
        expect (out).not.toContain ('&markets.as_map()');
        expect (out).not.toContain ('.into_dict()');
    });

    test ('positive: list element reads, len>0 head ternary, and Promise.all dict slots avoid into_dict', () => {
        const abs =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    publicGetPrice (params?: {}): Promise<Dict> { return undefined; }\n' +
            '    publicGetBook (params?: {}): Promise<Dict> { return undefined; }\n' +
            '}\n';
        const venue =
            "import demoBase from './abstract/demo.js';\n" +
            "import type { Dict, List } from './base/Exchange.js';\n" +
            'export default class demo extends demoBase {\n' +
            '    async inspectRows (raw: Dict, rowsParam: List): Promise<Dict> {\n' +
            '        const markets = this.safeList (raw, "markets", []);\n' +
            '        const marketsLength = markets.length;\n' +
            '        const firstMarket = (marketsLength > 0) ? markets[0] : {};\n' +
            '        const firstParam = rowsParam[0];\n' +
            '        let lastId: any = undefined;\n' +
            '        for (let i = 0; i < rowsParam.length; i++) {\n' +
            '            const entry = rowsParam[i];\n' +
            '            lastId = this.safeString (entry, "id");\n' +
            '        }\n' +
            '        const promises = [ this.publicGetPrice ({}), this.publicGetBook ({}) ];\n' +
            '        const [ priceResp, bookResp ] = await Promise.all (promises);\n' +
            '        const combined: Dict = { "price": priceResp, "book": bookResp };\n' +
            '        return {\n' +
            '            "m": this.safeString (firstMarket, "id"),\n' +
            '            "p": this.safeString (firstParam, "id"),\n' +
            '            "l": lastId,\n' +
            '            "c": combined,\n' +
            '        };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/types.ts': baseTypes, 'base/Exchange.ts': baseExchange, 'abstract/demo.ts': abs, 'demo.ts': venue }, 'demo.ts');
        expect (out).toContain ('markets.get(0)');
        expect (out).toContain ('if let Some(Value::Dict(__m)) = priceRespbookRespVariable.get(0)');
        expect (out).toContain ('if let Some(Value::Dict(__m)) = priceRespbookRespVariable.get(1)');
        expect (out).not.toContain ('.into_dict()');
    });

    test ('positive: Option<Market> nested safeDict ternary avoids into_dict', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            "import type { Dict, Market, Str } from './base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    extractCtx (parentSymbol: Str): Dict {\n' +
            '        let parentMarket: Market = undefined;\n' +
            '        if (parentSymbol !== undefined) {\n' +
            '            parentMarket = this.safeMarket (parentSymbol);\n' +
            '        }\n' +
            '        const ctx = (parentMarket !== undefined) ? this.safeDict (this.safeDict (parentMarket, "info", {}), "ctx", {}) : {};\n' +
            '        return { "v": this.safeString (ctx, "dayNtlVlm") };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/types.ts': baseTypes, 'base/Exchange.ts': baseExchange, 'demo.ts': venue }, 'demo.ts', [ 'market' ]);
        expect (out).toContain ('parentMarket.as_ref().and_then(|__p| __p.raw.as_map()).and_then(|__i| __i.get("info")).and_then(Value::as_map).and_then(|__c| __c.get("ctx"))');
        expect (out).not.toContain ('.into_dict()');
    });

    test ('negative: null/wrong-kind fallback uses Default::default() and never unwraps', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            "import type { Dict } from './base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    safeCheck (method: any, raw: string): Dict {\n' +
            '        const opts = this.safeValue (this.options, method, {});\n' +
            '        const parsed = this.parseJson (raw);\n' +
            '        return { "a": this.safeString (opts, "a"), "b": this.safeString (parsed, "b") };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/types.ts': baseTypes, 'base/Exchange.ts': baseExchange, 'demo.ts': venue }, 'demo.ts');
        expect (out).toContain ('else { Default::default() }');
        expect (out).not.toContain ('.unwrap()');
    });
});
