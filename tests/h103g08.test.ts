import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: pro/ws typed locals, parameters, ticker row reads, and lockstep index proofs', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type Str = string | undefined;\n' +
        'export type Int = number | undefined;\n' +
        'export type int = number;\n' +
        'export type Bool = boolean | undefined;\n' +
        'export type Strings = string[] | undefined;\n' +
        'export type List = any[];\n' +
        'export interface MarketInterface { id: string; symbol: string; type: string; spot: boolean; swap: boolean; contract: boolean; linear: boolean; }\n' +
        'export type Market = MarketInterface | undefined;\n' +
        'export interface Ticker { symbol: string; last?: number; }\n' +
        'export type Tickers = { [key: string]: Ticker };\n' +
        'export interface WsOrderBook { bids: any[]; asks: any[]; timestamp?: number; }\n' +
        'export class ArrayCacheByTimestamp { constructor (limit?: number) {} append (item: any) {} }\n' +
        'export class Client { subscriptions: Dict = {}; resolve (v: any, h: string) {} }\n' +
        'export class BaseExchange {\n' +
        '    ohlcvs: { [symbol: string]: { [tf: string]: ArrayCacheByTimestamp } } = {};\n' +
        '    orderbooks: { [symbol: string]: WsOrderBook } = {};\n' +
        '    balance: Dict = {};\n' +
        '    options: Dict = {};\n' +
        '    urls: Dict = {};\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeList2 (o: any, k1: any, k2: any, d: any[]): any[];\n' +
        '    safeList2 (o: any, k1: any, k2: any, d?: any[]): any[] | undefined;\n' +
        '    safeList2 (o: any, k1: any, k2: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeDictN (o: any, ks: any[], d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: string): string;\n' +
        '    safeString (o: any, k: any, d?: string): string | undefined;\n' +
        '    safeString (o: any, k: any, d: any = undefined): any { return d; }\n' +
        '    safeInteger (o: any, k: any, d?: number): number | undefined { return d; }\n' +
        '    safeBool (o: any, k: any, d?: boolean): boolean | undefined { return d; }\n' +
        '    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    market (symbol: string): Market { return undefined; }\n' +
        '    symbol (symbol: string): string { return symbol; }\n' +
        '    client (url: string): Client { return new Client (); }\n' +
        '    sortBy (arr: any, key: any): any[] { return []; }\n' +
        '    aggregate (book: any): any[] { return []; }\n' +
        '    extend (...a: any[]): Dict { return {}; }\n' +
        '    parseOrder (o: any, market: Market = undefined): Dict { return {}; }\n' +
        '    async watchMultiple (url: string, hashes: any, msg?: any, subHashes?: any, sub?: any): Promise<any> { return {}; }\n' +
        '}\n';

    const printWs = (className: string, body: string, goCfg: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h103g08-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (root, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            const src = "import { BaseExchange, Dict, Str, Int, int, Bool, Strings, List, Market, Ticker, Tickers, WsOrderBook, ArrayCacheByTimestamp, Client } from '../base/Exchange.js';\n"
                + `export default class ${className} extends BaseExchange {\n${body}}\n`;
            const filePath = path.join (root, 'pro', `${className}.ts`);
            fs.writeFileSync (filePath, src);
            const t: any = new Transpiler ({
                'verbose': false,
                'go': {
                    'asyncMethodSuffix': 'Async',
                    'nativeStoreFields': { 'markets': { 'rowStructReads': true, 'mapStorage': true } },
                    ...goCfg,
                },
            });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (filePath).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };

    test ('ohlcv cache local proven non-nil after guarded constructor write', () => {
        const pos = printWs ('ndax', `
    handleOhlcv (client: Client, message: Dict) {
        const symbol = this.safeString (message, 's');
        const timeframe = this.safeString (message, 't');
        this.ohlcvs[symbol] = this.safeDict (this.ohlcvs, symbol, {});
        let stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);
        if (stored === undefined) {
            const limit = this.safeInteger (this.options, 'OHLCVLimit', 1000);
            stored = new ArrayCacheByTimestamp (limit);
            this.ohlcvs[symbol][timeframe] = stored;
        }
        const length = stored.length;
        stored.append ([ 1, length ]);
        client.resolve (stored, symbol);
    }
`);
        expect (pos).toContain ('len(stored.ToArray())');
        expect (pos).not.toContain ('GetArrayLength(stored)');

        const negElse = printWs ('ndax', `
    handleOhlcv (client: Client, message: Dict) {
        const symbol = this.safeString (message, 's');
        const timeframe = this.safeString (message, 't');
        this.ohlcvs[symbol] = this.safeDict (this.ohlcvs, symbol, {});
        let stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);
        if (stored === undefined) {
            stored = new ArrayCacheByTimestamp (1000);
        } else {
            stored = undefined;
        }
        const length = stored.length;
        stored.append ([ 1, length ]);
        client.resolve (stored, symbol);
    }
`);
        expect (negElse).not.toContain ('len(stored.ToArray())');
    });

    test ('rebound safeList2 local with JSON safeList fallback prints []any natively', () => {
        const pos = printWs ('mexc', `
    handleTrades (client: Client, message: Dict) {
        const d = this.safeDictN (message, [ 'd', 'publicAggreDeals' ]);
        let trades = this.safeList2 (d, 'deals', 'dealsList', [ d ]);
        if (d === undefined) {
            trades = this.safeList (message, 'data', []);
        }
        for (let j = 0; j < trades.length; j++) {
            this.safeDict (trades, j);
        }
    }
`);
        expect (pos).toContain ('var trades []any = SafeList2Typed(d, "deals", "dealsList", []any{d})');
        expect (pos).toContain ('trades, _ = message["data"].([]any)');
        expect (pos).toContain ('for j := 0; j < len(trades); j++');
        expect (pos).not.toContain ('GetArrayLength(trades)');

        const negMutated = printWs ('mexc', `
    handleTrades (client: Client, message: Dict) {
        const d = this.safeDictN (message, [ 'd', 'publicAggreDeals' ]);
        let trades = this.safeList2 (d, 'deals', 'dealsList', [ d ]);
        if (d === undefined) {
            trades = this.safeList (message, 'data', []);
        }
        trades.push (1);
        return trades.length;
    }
`);
        expect (negMutated).not.toContain ('SafeList2Typed');
    });

    test ('class-qualified asyncTickerMapCallees with this.symbol(symbol) key', () => {
        const body = `
    async subscribeWsTickers (methodName: string, symbols: Strings = undefined, params: Dict = {}): Promise<Tickers> {
        return {};
    }
    async watchTicker (symbol: string, params: Dict = {}): Promise<Ticker> {
        const tickers = await this.subscribeWsTickers ('watchTicker', [ symbol ], params);
        return tickers[this.symbol (symbol)];
    }
`;
        const pos = printWs ('backpack', body, { 'asyncTickerMapCallees': [ 'Backpack.SubscribeWsTickers' ] });
        expect (pos).toContain ('var tickers map[string]Ticker =');
        expect (pos).toContain ('TickerToMap(tickers[this.Symbol(symbol)])');
        expect (pos).not.toContain ('GetValue(tickers');

        const neg = printWs ('backpack', body, { 'asyncTickerMapCallees': [] });
        expect (neg).not.toContain ('var tickers map[string]Ticker =');
    });

    test ('parseWsBidAsk orderbook map param and nil-init market local for getUrlByMarket', () => {
        const bybitOut = printWs ('bybit', `
    parseWsBidAsk (orderbook: WsOrderBook, market: Market = undefined) {
        const bids = this.sortBy (this.aggregate (orderbook['bids']), 0);
        const asks = this.sortBy (this.aggregate (orderbook['asks']), 0);
        return [ bids, asks ];
    }
    handleBook (symbol: string, market: Market) {
        return this.parseWsBidAsk (this.orderbooks[symbol], market);
    }
`);
        expect (bybitOut).toContain ('func (this *bybit) ParseWsBidAsk(orderbook map[string]any');
        expect (bybitOut).toContain ('orderbook["bids"]');
        expect (bybitOut).toContain ('orderbook["asks"]');
        expect (bybitOut).not.toContain ('GetValue(orderbook');

        const gateOut = printWs ('gate', `
    getUrlByMarket (market: any): string {
        if (this.safeBool (market, 'contract', false)) {
            return this.safeString (this.safeDict (this.urls['api'], market['type']), 'usdt', '');
        }
        return this.safeString (this.urls['api'], market['type'], '');
    }
    async fetchOrderWs (symbol: Str = undefined) {
        let market: Market = undefined;
        if (symbol !== undefined) {
            market = this.market (symbol);
        }
        const url = this.getUrlByMarket (market);
        return this.parseOrder ({ 'url': url }, market);
    }
`);
        expect (gateOut).toContain ('var market map[string]any = nil');
        expect (gateOut).toContain ('func (this *gate) GetUrlByMarket(market map[string]any) string');
        expect (gateOut).toContain ('market["type"]');
        expect (gateOut).not.toContain ('GetValue(market');

        const gateNeg = printWs ('gate', `
    getUrlByMarket (market: any): string {
        if (market === undefined) {
            return '';
        }
        return this.safeString (this.urls['api'], market['type'], '');
    }
    async fetchOrderWs (symbol: Str = undefined) {
        let market: Market = undefined;
        if (symbol !== undefined) {
            market = this.market (symbol);
        }
        return this.getUrlByMarket (market);
    }
`);
        expect (gateNeg).toContain ('func (this *gate) GetUrlByMarket(market any) string');
    });

    test ('pro int-index slice methods, lockstep slice params, GetArgAnySlice, and caller-bounded int params', () => {
        const nadoOut = printWs ('nado', `
    async watchMany (symbols: string[], params: Dict = {}) {
        const markets: Market[] = [];
        const messageHashes: string[] = [];
        const subscriptionParams: Dict[] = [];
        for (let i = 0; i < symbols.length; i++) {
            markets.push (this.market (symbols[i]));
            messageHashes.push ('m:' + symbols[i]);
            subscriptionParams.push (this.extend (params, {}));
        }
        return await this.watchPublicMultiple ('trade', markets, messageHashes, params, subscriptionParams);
    }
    async watchPublicMultiple (streamType: string, markets: Market[], messageHashes: string[], params: Dict = {}, subscriptionParams: Dict[] | undefined = undefined) {
        for (let i = 0; i < messageHashes.length; i++) {
            const m = markets[i];
            const rp = (subscriptionParams === undefined) ? params : subscriptionParams[i];
            this.safeDict (m, 'id');
            this.safeDict (rp, 'id');
        }
    }
`);
        expect (nadoOut).toContain ('markets []any, messageHashes []string');
        expect (nadoOut).toContain ('var subscriptionParams []any = GetArgAnySlice(optionalArgs, 1, nil)');
        expect (nadoOut).toContain ('markets[i]');
        expect (nadoOut).toContain ('rp = subscriptionParams[i]');
        expect (nadoOut).not.toContain ('GetValue(markets');
        expect (nadoOut).not.toContain ('GetValue(subscriptionParams');

        const pdxOut = printWs ('paradex', `
    unsubscribedChannels (url: string, channels: string[]): number[] {
        const client = this.client (url);
        const result: number[] = [];
        for (let i = 0; i < channels.length; i++) {
            if (!(channels[i] in client.subscriptions)) {
                result.push (i);
            }
        }
        return result;
    }
    async subscribeChannels (url: string, messageHashes: string[], channels: string[], params: Dict = {}) {
        const missing = this.unsubscribedChannels (url, channels);
        const missingLength = missing.length;
        if (missingLength === 0) {
            return await this.watchMultiple (url, messageHashes, undefined, channels);
        }
        const index = missing[0];
        const sub = { 'messageHashes': [ messageHashes[index] ] };
        return await this.watchMultiple (url, messageHashes, params, [ channels[index] ], sub);
    }
    async unsubscribeChannelAt (url: string, channel: string, subMessageHashes: string[], index: int, params: Dict = {}) {
        const hashes = [ subMessageHashes[index] ];
        return hashes;
    }
    async unsubscribeChannels (url: string, channels: string[], subMessageHashes: string[], params: Dict = {}) {
        for (let i = 0; i < channels.length; i++) {
            await this.unsubscribeChannelAt (url, channels[i], subMessageHashes, i, params);
        }
    }
    async watchFlow (symbols: string[], params: Dict = {}) {
        const channels: string[] = [];
        const messageHashes: string[] = [];
        for (let i = 0; i < symbols.length; i++) {
            const market = this.market (symbols[i]);
            channels.push ('c:' + symbols[i]);
            messageHashes.push ('h:' + this.safeString (market, 'symbol'));
        }
        await this.subscribeChannels ('wss://x', messageHashes, channels, params);
        await this.unsubscribeChannels ('wss://x', channels, messageHashes, params);
    }
`);
        expect (pdxOut).toContain ('func (this *paradex) UnsubscribedChannels(url string, channels []string) []int');
        expect (pdxOut).toContain ('var index int = missing[0]');
        expect (pdxOut).toContain ('[]any{messageHashes[index]}');
        expect (pdxOut).toContain ('[]any{channels[index]}');
        expect (pdxOut).toContain ('subMessageHashes []any, index int');
        expect (pdxOut).toContain ('var hashes []any = []any{subMessageHashes[index]}');
        expect (pdxOut).not.toContain ('GetValue(channels');
        expect (pdxOut).not.toContain ('GetValue(messageHashes');
        expect (pdxOut).not.toContain ('GetValue(subMessageHashes');

        const negUnguarded = printWs ('nado', `
    async watchMany (symbols: string[], params: Dict = {}) {
        const markets: Market[] = [];
        const messageHashes: string[] = [];
        const subscriptionParams: Dict[] = [];
        for (let i = 0; i < symbols.length; i++) {
            markets.push (this.market (symbols[i]));
            messageHashes.push ('m:' + symbols[i]);
            subscriptionParams.push (this.extend (params, {}));
        }
        return await this.watchPublicMultiple ('trade', markets, messageHashes, params, subscriptionParams);
    }
    async watchPublicMultiple (streamType: string, markets: Market[], messageHashes: string[], params: Dict = {}, subscriptionParams: Dict[] | undefined = undefined) {
        for (let i = 0; i < messageHashes.length; i++) {
            const rp = subscriptionParams[i];
            this.safeDict (rp, 'id');
        }
    }
`);
        expect (negUnguarded).toContain ('GetValue(subscriptionParams, i)');
    });

    test ('ws balance merge reads unmutated extend copy natively without GetValue or AddElementToObject', () => {
        const balanceCfg = { 'nativeStoreFields': { 'balance': { 'mapStorage': true } } };
        const pos = printWs ('paradex', `
    parseWsBalance (data: Dict): any {
        return data;
    }
    handleBalance (client: Client, data: Dict) {
        const balance = this.parseWsBalance (data);
        if (this.balance === undefined) {
            this.balance = {};
        }
        const balanceCopy: Dict = this.extend ({}, balance);
        const keys = Object.keys (balanceCopy);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            this.balance[key] = balance[key];
        }
        client.resolve (this.balance, 'balance');
    }
`, balanceCfg);
        expect (pos).toContain ('this.Balance[key] = balanceCopy[key]');
        expect (pos).not.toContain ('GetValue(balance, key)');
        expect (pos).not.toContain ('AddElementToObject(');

        const negMutated = printWs ('paradex', `
    parseWsBalance (data: Dict): any {
        return data;
    }
    handleBalance (client: Client, data: Dict) {
        const balance = this.parseWsBalance (data);
        const balanceCopy: Dict = this.extend ({}, balance);
        balanceCopy['x'] = 1;
        const keys = Object.keys (balanceCopy);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            this.balance[key] = balance[key];
        }
    }
`, balanceCfg);
        expect (negMutated).toContain ('GetValue(balance, key)');
    });
});
