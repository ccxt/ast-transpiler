import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoDictParams } from '../src/goTranspiler';

describe('hx12 H131-G03: concrete optional int-default parameters for non-interface methods', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h131-g03-'));
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const transpile = (src: string): string => {
        const root = fs.mkdtempSync(path.join(tmp, 'case-'));
        const file = path.join(root, 'ex.ts');
        fs.writeFileSync(file, src);
        const t: any = new Transpiler({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 } } });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoDictParams(t.goTranspiler);
        return t.transpileGoByPath(file).content;
    };

    test('promotes handleUntilOptionString, customParseBidAsk, customParseOrderBook, stream, waitForTransactionReceipt, buildOHLCVC, setHeartbeat to concrete parameters', () => {
        const out = transpile(`
            type Dict = { [key: string]: any };
            type Int = number | undefined;
            type Str = string | undefined;
            type Market = Dict;
            type Num = number | undefined;
            type int = number;
            class ex {
                id: string = 'ex';
                options: Dict = {};
                safeInteger (o: any, k: any, d: Int = undefined): Int { return d; }
                safeInteger2 (o: any, k1: any, k2: any, d: Int = undefined): Int { return d; }
                safeString (o: any, k: any, d: Str = undefined): Str { return d; }
                safeBool (o: any, k: any, d: any = undefined): any { return d; }
                safeList (o: any, k: any, d: any = undefined): any[] { return []; }
                omit (o: any, k: any): Dict { return o; }
                extend (a: any, b: any): Dict { return a; }
                numberToString (x: any): string { return ''; }
                parseToInt (x: any): number { return 0; }
                parseNumber (x: any): Num { return 0; }
                iso8601 (x: any): Str { return ''; }
                sortBy (a: any, k: any, d: boolean = false): any[] { return a; }
                parseTimeframe (tf: string): number { return 60; }
                milliseconds (): number { return 1; }
                async sleep (ms: number): Promise<void> { return; }
                async ethRpc (url: any, m: string, p: any[]): Promise<any> { return {}; }
                async requestWs (m: string, r: Dict): Promise<any> { return {}; }
                handleRouteAndParams (m: string, p: Dict): Dict { return p; }
                handleUntilOptionString (key: string, request: Dict, params: Dict = {}, multiplier: int = 1): [Dict, Dict] {
                    const until = this.safeInteger2 (params, 'until', 'till');
                    if (until !== undefined) {
                        request[key] = this.numberToString (this.parseToInt (until * multiplier));
                        return [ request, this.omit (params, [ 'until', 'till' ]) ];
                    }
                    return [ request, params ];
                }
                customParseBidAsk (bidask: any[], priceKey: number = 0, amountKey: number = 1, market: Market = undefined): Num[] {
                    const amount = this.safeString (bidask, amountKey);
                    return [ this.parseNumber (this.safeString (bidask, priceKey)), this.parseNumber (amount) ];
                }
                customParseOrderBook (orderbook: Dict, symbol: string, timestamp: Int = undefined, bidsKey: string = 'bids', asksKey: string = 'asks', priceKey: number = 0, amountKey: number = 1, market: Market = undefined): Dict {
                    const result: Dict = { 'symbol': symbol, 'timestamp': timestamp, 'datetime': this.iso8601 (timestamp) };
                    const sides: string[] = [ bidsKey, asksKey ];
                    for (let i = 0; i < sides.length; i++) {
                        const side = sides[i];
                        const orders: Num[][] = [];
                        const bidasks = this.safeList (orderbook, side, []);
                        for (let k = 0; k < bidasks.length; k++) {
                            orders.push (this.customParseBidAsk (bidasks[k], priceKey, amountKey, market));
                        }
                        result[side] = orders;
                    }
                    return result;
                }
                stream (type: Str, subscriptionHash: Str, numSubscriptions: Int = 1): string {
                    const subscriptionsByStream = this.safeInteger (this.options, 'count', 0);
                    const newNumSubscriptions = subscriptionsByStream + numSubscriptions;
                    this.options['count'] = newNumSubscriptions;
                    return '0';
                }
                async waitForTransactionReceipt (rpcUrl: Str, txHash: Str, timeout: Int = 60000): Promise<any> {
                    const start = this.milliseconds ();
                    while ((this.milliseconds () - start) < timeout) {
                        const receipt = await this.ethRpc (rpcUrl, 'eth_getTransactionReceipt', [ txHash ]);
                        if (receipt !== undefined) {
                            return receipt;
                        }
                        await this.sleep (2000);
                    }
                    return undefined;
                }
                buildOHLCVC (trades: any[], timeframe: string = '1m', since: number = 0, limit: number = 2147483647): any[] {
                    const ms = this.parseTimeframe (timeframe) * 1000;
                    const oldest = Math.min (trades.length, limit);
                    return [ ms, since, oldest ];
                }
                async setHeartbeat (interval: Int = 30, params: Dict = {}) {
                    const paramsResolved = this.handleRouteAndParams ('setHeartbeat', params);
                    const request = this.extend ({ 'interval': interval }, paramsResolved);
                    return await this.requestWs ('public/set_heartbeat', request);
                }
                async callers (rpcUrl: string, txHash: string, trades: any[], items: string[]): Promise<any> {
                    const [ r1, p1 ] = this.handleUntilOptionString ('end_time', {}, {}, 1000000);
                    const s1 = this.stream ('spot', 'h1');
                    const n = items.length;
                    const s2 = this.stream ('spot', 'h2', n);
                    const rec = await this.waitForTransactionReceipt (rpcUrl, txHash);
                    const oh1 = this.buildOHLCVC (trades, '1m', 0, 2147483647);
                    const oh2 = this.buildOHLCVC (trades, '5m');
                    const hb = await this.setHeartbeat ();
                    return [ r1, p1, s1, s2, rec, oh1, oh2, hb ];
                }
            }
        `);
        expect(out).not.toContain('GetArgInt64(');
        expect(out).toContain('HandleUntilOptionString(key any, request any, params map[string]any, multiplier int64)');
        expect(out).toContain('CustomParseBidAsk(bidask any, priceKey int64, amountKey int64, market map[string]any)');
        expect(out).toContain('CustomParseOrderBook(orderbook any, symbol any, timestamp *int64, bidsKey string, asksKey string, priceKey int64, amountKey int64, market map[string]any)');
        expect(out).toContain('Stream(typeVar any, subscriptionHash any, numSubscriptions int)');
        expect(out).toContain('subscriptionsByStream + int64(numSubscriptions)');
        expect(out).toContain('this.Stream("spot", "h1", 1)');
        expect(out).toContain('this.Stream("spot", "h2", n)');
        expect(out).toContain('WaitForTransactionReceipt(rpcUrl any, txHash any, timeout int64)');
        expect(out).toContain('go this.waitForTransactionReceiptBody(ch, rpcUrl, txHash, timeout)');
        expect(out).toContain('waitForTransactionReceiptBody(ch chan any, rpcUrl any, txHash any, timeout int64)');
        expect(out).toContain('this.WaitForTransactionReceipt(rpcUrl, txHash, 60000)');
        expect(out).toContain('BuildOHLCVC(trades any, timeframe string, since int64, limit int64)');
        expect(out).toContain('this.BuildOHLCVC(trades, "1m", 0, 2147483647)');
        expect(out).toContain('this.BuildOHLCVC(trades, "5m", 0, 2147483647)');
        expect(out).toContain('SetHeartbeat(interval int64, params map[string]any)');
        expect(out).toContain('go this.setHeartbeatBody(ch, interval, params)');
        expect(out).toContain('setHeartbeatBody(ch chan any, interval int64, params map[string]any)');
        expect(out).toContain('this.SetHeartbeat(30, map[string]any{})');
    });

    test('appends omitted default when nullable *string arg wrapper re-prints call args (stream & waitForTransactionReceipt)', () => {
        const root = fs.mkdtempSync(path.join(tmp, 'tree-'));
        fs.mkdirSync(path.join(root, 'ts', 'src', 'base'), { recursive: true });
        fs.mkdirSync(path.join(root, 'ts', 'src', 'pro'), { recursive: true });
        fs.writeFileSync(path.join(root, 'ts', 'src', 'base', 'Exchange.ts'), `
            export class Exchange {
                options: { [key: string]: any } = {};
                safeString (o: any, k: any, d: string | undefined = undefined): string | undefined { return d; }
                safeInteger (o: any, k: any, d: number | undefined = undefined): number | undefined { return d; }
                milliseconds (): number { return 1; }
            }
        `);
        const file = path.join(root, 'ts', 'src', 'pro', 'binance.ts');
        fs.writeFileSync(file, `
            import { Exchange } from '../base/Exchange.js';
            type Dict = { [key: string]: any };
            type Int = number | undefined;
            type Str = string | undefined;
            class binance extends Exchange {
                stream (type: Str, subscriptionHash: Str, numSubscriptions: Int = 1): string {
                    const byHash: Dict = {};
                    const s = this.safeString (byHash, subscriptionHash);
                    if (subscriptionHash !== undefined) {
                        byHash[subscriptionHash] = s;
                    }
                    const cur = this.safeInteger (this.options, 'n', 0);
                    this.options['n'] = cur + numSubscriptions;
                    return '0';
                }
                async waitForTransactionReceipt (rpcUrl: Str, txHash: Str, timeout: Int = 60000): Promise<any> {
                    return (this.milliseconds () < timeout) ? txHash : rpcUrl;
                }
                async caller (): Promise<any> {
                    const t = 'spot';
                    const h = 'hash';
                    const a = this.stream (t, 'multipleOHLCV');
                    const b = this.stream (t, h);
                    const c = await this.waitForTransactionReceipt ('https://rpc', h);
                    return [ a, b, c ];
                }
            }
        `);
        const cwd = process.cwd();
        let out = '';
        try {
            process.chdir(root);
            const t: any = new Transpiler({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 }, unifiedNullableStringParams: { waitForTransactionReceipt: [ 1 ] } } });
            installCcxtGoHooks(t.goTranspiler);
            installCcxtGoLocalTypes(t.goTranspiler);
            installCcxtGoDictParams(t.goTranspiler);
            out = t.transpileGoByPath('ts/src/pro/binance.ts').content;
        } finally {
            process.chdir(cwd);
        }
        expect(out).toContain('Stream(typeVar string, subscriptionHash *string, numSubscriptions int)');
        expect(out).toContain('this.Stream(t, SafeStringPtr("multipleOHLCV"), 1)');
        expect(out).toContain('this.Stream(t, &h, 1)');
        expect(out).toContain('this.WaitForTransactionReceipt("https://rpc", &h, 60000)');
    });

    test('negative: luno customParseBidAsk with string IndexType defaults keeps optionalArgs', () => {
        const out = transpile(`
            type IndexType = number | string;
            class luno {
                customParseBidAsk (bidask: any, priceKey: IndexType = 'price', amountKey: IndexType = 'volume', thirdKey: IndexType = 2): any[] {
                    return [ bidask, priceKey, amountKey, thirdKey ];
                }
            }
        `);
        expect(out).toContain('CustomParseBidAsk(bidask any, optionalArgs ...any)');
    });

    test('unified IExchange fetchTrades with numeric limit default emits concrete typed params without GetArgInt64', () => {
        const out = transpile(`
            type Dict = { [key: string]: any };
            type Int = number | undefined;
            class htx {
                async fetchTrades (symbol: string, since: Int = undefined, limit: Int = 1000, params: Dict = {}): Promise<any[]> {
                    const request: Dict = {};
                    if (limit !== undefined) {
                        request['size'] = Math.min (limit, 2000);
                    }
                    return [ request, since, params ];
                }
            }
        `);
        expect(out).toContain('FetchTrades(symbol any, since *int64, limitArg *int64, params map[string]any)');
        expect(out).toContain('var limit int64 = 1000');
        expect(out).toContain('request["size"] = min(limit, 2000)');
        expect(out).not.toContain('GetArgInt64(');
    });
});
