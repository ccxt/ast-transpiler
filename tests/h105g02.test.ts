import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('go: H105-G02 native SafeListSlice lowering', () => {
    const transpileFiles = (files: { [rel: string]: string }, entry: string, extraConfig: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h105g02-'));
        try {
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (tmp, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t: any = new Transpiler ({ verbose: false, go: Object.assign ({ parser: { NUM_LINES_END_FILE: 0 }, asyncMethodSuffix: 'Async', asyncSuffixExemptPaths: [ '(^|/)ts/src/abstract/' ] }, extraConfig) } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (tmp, entry)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseTypes = [
        'export type Dict = { [key: string]: any };',
        'export type List = any[];',
        'export type Str = string | undefined;',
        'export type Int = number | undefined;',
        'export interface MarketInterface { id: string; symbol: string; info: any; }',
        'export type Market = MarketInterface | undefined;',
        'export interface OrderBook { asks: any; bids: any; }',
    ].join ('\n') + '\n';

    const baseExchange = [
        'import { Dict, List, Str, Market, OrderBook } from "./types.js";',
        'export class Exchange {',
        '    options: Dict = {};',
        '    safeDict (o: any, k: any, d?: Dict): Dict { return o; }',
        '    safeList (o: any, k: any, d?: List): List { return o; }',
        '    safeString (o: any, k: any, d?: Str): Str { return undefined; }',
        '    safeValue (o: any, k: any, d?: any): any { return o; }',
        '    inArray (v: any, a: any): boolean { return false; }',
        '    market (symbol: string): Market { return undefined; }',
        '    extend (...args: any[]): Dict { return {}; }',
        '    parseMarkets (ms: any): any[] { return []; }',
        '    handleDeltas (bookside: any, deltas: any) {}',
        '    handleBookDelta (orderbook: OrderBook, delta: any) {}',
        '    parseMarket (market: Dict): Market { return undefined; }',
        '    parseBalance (response: any): Dict { return {}; }',
        '    handleErrors (code: number, reason: string, url: string, method: string, headers: Dict, body: string, response: any, requestHeaders: any, requestBody: Str) {}',
        '    arrayConcat (a: any[], b: any[]): any[] { return a; }',
        '    fixStringifiedJsonMembers (s: any): any { return s; }',
        '    parseJson (s: any): any { return {}; }',
        '    requireEventQuery (params: Dict) {}',
        '    async request (path: string, api: string[], method: string, params: Dict = {}): Promise<any> { return undefined; }',
        '    async publicGetOrders (params: Dict = {}): Promise<any> { return this.request ("orders", [ "public" ], "GET", params); }',
        '    async fetchWebEndpoint (method: string, endpoint: string, returnAsJson: boolean): Promise<any> { return undefined; }',
        '}',
    ].join ('\n') + '\n';

    test ('positive: typed map options, params, rebinds, returns, 1-hop, HandleDeltas, and nil checks lower natively', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict, List, Str, OrderBook } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    readOptions (params: Dict = {}): number {',
            '        const opts = this.safeDict (this.options, "fetchMarkets");',
            '        const defaults = [ "spot", "swap" ];',
            '        let types = undefined;',
            '        if (opts !== undefined) {',
            '            types = this.safeList (opts, "types", defaults);',
            '        } else {',
            '            types = this.safeList (this.options, "fetchMarkets", defaults);',
            '        }',
            '        let selfTypes = [ "spot", "swap" ];',
            '        if (opts !== undefined) {',
            '            selfTypes = this.safeList (opts, "selfTypes", selfTypes);',
            '        } else {',
            '            selfTypes = this.safeList (this.options, "selfMarkets", selfTypes);',
            '        }',
            '        let count = 0;',
            '        for (let i = 0; i < types.length; i++) {',
            '            const t = this.safeString (types, i);',
            '            if (t !== undefined) { count += 1; }',
            '        }',
            '        for (let i = 0; i < selfTypes.length; i++) {',
            '            const s = selfTypes[i];',
            '            if (s !== undefined) { count += 1; }',
            '        }',
            '        const tags: List = this.safeList (params, "tags", []);',
            '        const extra = this.safeList (this.options, "defaultUnderlying", [ "BTC-USD" ]);',
            '        return count + (this.inArray ("a", tags) ? 1 : 0) + extra.length;',
            '    }',
            '    parseFlags (flags: Str): string[] {',
            '        const table: Dict = { "1": [ "a" ] };',
            '        return this.safeList (table, flags, []) as string[];',
            '    }',
            '    readMarketHop (symbol: string): boolean {',
            '        const market = this.market (symbol);',
            '        const orderTypes: List = this.safeList (market["info"], "orderTypes", []);',
            '        const resp: Dict = {};',
            '        const trades: List = this.safeList (resp, market["id"], []);',
            '        return this.inArray ("LIMIT", orderTypes) || this.inArray ("x", trades);',
            '    }',
            '    checkNilOptions (params: Dict = {}): boolean {',
            '        if (this.safeList (this.options, "securities") === undefined) {',
            '            return false;',
            '        }',
            '        const hasChild = (this.safeList (params, "childOrders") !== undefined);',
            '        return hasChild;',
            '    }',
            '    checkMatrix (symbolsAndTimeframes: string[][]): boolean {',
            '        const n = symbolsAndTimeframes.length;',
            '        if ((n === 0) || (this.safeList (symbolsAndTimeframes, 0) === undefined)) {',
            '            return false;',
            '        }',
            '        return true;',
            '    }',
            '    handleOrderBookMessage (orderbook: OrderBook, message: Dict) {',
            '        const box: Dict = this.extend ({}, message);',
            '        this.handleDeltas (orderbook["asks"], this.safeList (box, "a", []));',
            '    }',
            '    handleCryptocomBook (orderbook: OrderBook, message: Dict, isSnap: boolean) {',
            '        const data = this.safeDict (this.safeList (message, "data"), 0);',
            '        let books = data;',
            '        if (!isSnap) {',
            '            books = this.safeDict (data, "update", {});',
            '        }',
            '        this.handleDeltas (orderbook["asks"], this.safeList (books, "asks", []));',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/demo.ts': venue,
        }, 'ts/src/demo.ts', {
            'unifiedSliceParams': {
                'handleDeltas': { 1: '[]any' },
                'checkMatrix': { 0: '[][]any' },
            },
        });
        expect (out).not.toContain ('SafeListSlice');
        expect (out).toContain ('opts["types"].([]any)');
        expect (out).toContain ('this.Options["fetchMarkets"].([]any)');
        expect (out).toContain ('params["tags"].([]any)');
        expect (out).toContain ('this.Options["defaultUnderlying"].([]any)');
        expect (out).toContain ('table[*flags].([]any)');
        expect (out).toContain ('market["info"].(map[string]any)');
        expect (out).toContain ('market["id"].(string)');
        expect (out).toContain ('this.Options["securities"].([]any)');
        expect (out).toContain ('params["childOrders"].([]any)');
        expect (out).toContain ('len(symbolsAndTimeframes) > 0');
        expect (out).toContain ('box["a"].([]any)');
        expect (out).toContain ('books.(map[string]any)');
    });

    test ('positive: decoded-JSON any boxes (parse*, handleBookDelta, self-fallback, int-key, safeDict hop) lower natively', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict, List, Str, OrderBook } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    override handleBookDelta (orderbook: OrderBook, delta: any) {',
            '        const bids: List = this.safeList (delta, "b", []);',
            '        const asks: List = this.safeList (this.safeDict (delta, "changes", delta), "a", []);',
            '        this.handleDeltas (orderbook["bids"], bids);',
            '        this.handleDeltas (orderbook["asks"], asks);',
            '    }',
            '    override parseMarket (pairObj: Dict): any {',
            '        const market: List = this.safeList (pairObj, 1, []);',
            '        return this.inArray ("BTC", market);',
            '    }',
            '    override parseBalance (response: any): Dict {',
            '        const balances: List = this.safeList (response, "balances", response);',
            '        let total = 0;',
            '        for (let i = 0; i < balances.length; i++) {',
            '            const entry = this.safeDict (balances, i);',
            '            if (entry !== undefined) { total += 1; }',
            '        }',
            '        return { "n": total };',
            '    }',
            '    override handleErrors (code: number, reason: string, url: string, method: string, headers: Dict, body: string, response: any, requestHeaders: any, requestBody: Str) {',
            '        const errs: List = this.safeList (response, "errors", []);',
            '        if (this.inArray ("E", errs)) {',
            '            return;',
            '        }',
            '    }',
            '    async loadWeb (): Promise<any[]> {',
            '        const data = await this.fetchWebEndpoint ("fetchCurrencies", "web", true);',
            '        const rows: List = this.safeList (data, "data", []);',
            '        return this.parseMarkets (rows);',
            '    }',
            '    async loadJsonParse (request: Dict = {}): Promise<any[]> {',
            '        let response: any = undefined;',
            '        response = await this.publicGetOrders (request);',
            '        if (typeof response === "string") {',
            '            response = JSON.parse (response);',
            '        }',
            '        const orders: Dict[] = this.safeList (response, "data", []);',
            '        return this.parseMarkets (orders);',
            '    }',
            '    async loadArrayCheck (request: Dict = {}): Promise<any[]> {',
            '        const response = await this.publicGetOrders (request);',
            '        if (Array.isArray (response)) {',
            '            return this.parseMarkets (response);',
            '        }',
            '        const tradesById: Dict = this.extend ({}, response);',
            '        const keys = Object.keys (tradesById);',
            '        let out: List = [];',
            '        for (let i = 0; i < keys.length; i++) {',
            '            const marketId = keys[i];',
            '            const rawTrades: Dict[] = this.safeList (response, marketId, []);',
            '            out = this.arrayConcat (out, rawTrades);',
            '        }',
            '        return out;',
            '    }',
            '    async loadFixJson (request: Dict = {}): Promise<any[]> {',
            '        let response: Dict | string = undefined;',
            '        response = await this.publicGetOrders (request);',
            '        if (typeof response === "string") {',
            '            response = this.fixStringifiedJsonMembers (response);',
            '            const parsedResponse: Dict = this.parseJson (response);',
            '            response = parsedResponse;',
            '        }',
            '        const data = this.safeDict (response, "data", {});',
            '        const result = this.safeList (data, "orders", []);',
            '        return this.parseMarkets (result);',
            '    }',
            '    async loadPreLaunch (request: Dict = {}): Promise<any[]> {',
            '        let preLaunchMarkets: Dict = [];',
            '        const promises = await Promise.all ([ this.publicGetOrders (request), this.publicGetOrders (request) ]);',
            '        preLaunchMarkets = this.safeDict (promises, 1, {});',
            '        const preLaunchData = this.safeDict (preLaunchMarkets, "result", {});',
            '        const preLaunchList = this.safeList (preLaunchData, "list", []);',
            '        return this.parseMarkets (preLaunchList);',
            '    }',
            '    async loadTags (params: Dict = {}): Promise<any[]> {',
            '        this.requireEventQuery (params);',
            '        const requestedTags = this.safeList (params, "tags", []);',
            '        return this.parseMarkets (requestedTags);',
            '    }',
            '    async loadLiteralSlice (historyTypes: string[]): Promise<any[]> {',
            '        const typesList = this.safeList ({ "types": historyTypes }, "types", []);',
            '        return this.parseMarkets (typesList);',
            '    }',
            '    async rebindPtrKey (params: Dict = {}): Promise<any[]> {',
            '        const trades: Dict = this.extend ({}, params);',
            '        const marketId = this.safeString (params, "id");',
            '        let symbolTrades: List = [];',
            '        if (params["m"] === "a") {',
            '            symbolTrades = this.safeList (trades, marketId, []);',
            '        }',
            '        return this.parseMarkets (symbolTrades);',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/demo.ts': venue,
        }, 'ts/src/demo.ts');
        expect (out).not.toContain ('SafeListSlice');
        expect (out).toContain ('delta.(map[string]any)');
        expect (out).toContain ('pairObj.([]any)');
        expect (out).toContain ('response.([]any)');
        expect (out).toContain ('response.(map[string]any)');
        expect (out).toContain ('data.(map[string]any)');
        expect (out).toContain ('StringSliceToList(historyTypes)');
        expect (out).not.toMatch (/^\t\tif marketId != nil \{\n\t\t\tsymbolTrades, _ = trades\[\*marketId\]\.\(\[\]any\)\n\}$/m);
        expect (out).toContain ('\t\tif marketId != nil {\n\t\t\tsymbolTrades, _ = trades[*marketId].([]any)\n\t\t}');
    });

    test ('negative: untyped arbitrary helper parameter keeps SafeListSlice (no blind cast)', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { List } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    customHelper (unknownBox: any): boolean {',
            '        const items: List = this.safeList (unknownBox, "items", []);',
            '        return this.inArray ("x", items);',
            '    }',
            '    customReturn (unknownBox: any): string[] {',
            '        return this.safeList (unknownBox, "items", []) as string[];',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/demo.ts': venue,
        }, 'ts/src/demo.ts');
        expect (out).toContain ('this.SafeListSlice(unknownBox, "items", []any{})');
    });
});
