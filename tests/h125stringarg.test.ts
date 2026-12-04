import fs from 'fs';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoLocalTypes } from '../src/goTranspiler';

const tmp = path.join (__dirname, 'files', 'tmp-h125stringarg-' + (process.env.JEST_WORKER_ID || '0'));

describe ('h125: Go StringArg emitter removed; test.sharedMethods fetchBestBidAsk and Str-annotated exchange.safeString stay typed', () => {
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('fetchBestBidAsk prints string params and Str-annotated exchange.safeString derefs inside nil guard without StringArg', () => {
        const baseDir = path.join (tmp, 'ts', 'src', 'test', 'Exchange', 'base');
        fs.mkdirSync (baseDir, { recursive: true });
        const file = path.join (baseDir, 'test.sharedMethods.ts');
        fs.writeFileSync (file, `
type Str = string | undefined;
class Exchange {
    markets: any;
    safeString (d: any, k: any): Str { return undefined; }
    featureValue (symbol: string, feature: string): any { return undefined; }
    async fetchOrderBook (symbol: string): Promise<any> { return {}; }
    async fetchTicker (symbol: string): Promise<any> { return {}; }
}
async function fetchBestBidAsk (exchange: any, method: string, symbol: string) {
    await exchange.fetchOrderBook (symbol);
    await exchange.fetchTicker (symbol);
}
function tickerExceptionNeedsOhlcv (exchange: Exchange, ticker: any): boolean {
    const symbol: Str = exchange.safeString (ticker, 'symbol');
    if (symbol !== undefined) {
        if (exchange.featureValue (symbol, 'fetchOHLCV') !== undefined) {
            return true;
        }
    }
    return false;
}
function unannotatedSafeString (exchange: Exchange, entry: any, key: any) {
    const actualSymbol = exchange.safeString (entry, key);
    return actualSymbol;
}
`);
        const t = new Transpiler ({
            go: {
                useTypeScriptChecker: true,
                unifiedStringParams: { fetchOrderBook: [ 0 ], fetchTicker: [ 0 ], featureValue: [ 0 ] },
            },
        });
        installCcxtGoLocalTypes (t.goTranspiler);
        const out = t.transpileGoByPath (file).content;
        expect (out).toContain ('FetchBestBidAsk(exchange any, method string, symbol string)');
        expect (out).toContain ('exchange.FetchOrderBook(symbol)');
        expect (out).toContain ('exchange.FetchTicker(symbol)');
        expect (out).toContain ('var symbol *string = exchange.SafeString(ticker, "symbol")');
        expect (out).toContain ('exchange.FeatureValue(*symbol, "fetchOHLCV")');
        expect (out).toContain ('var actualSymbol *string = exchange.SafeString(entry, key)');
        expect (out).not.toContain ('StringArg(');
    });
});
