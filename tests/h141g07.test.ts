import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

function makeTranspiler () {
    const t = new Transpiler ({ 'verbose': false, 'go': { 'useTypeScriptChecker': true } });
    installCcxtGoLocalTypes (t.goTranspiler, undefined, { 'isRoundNumber': [ 0 ] });
    installCcxtGoHooks (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler);
    return t;
}

function transpileTestFile (relPath: string, code: string): string {
    const tmpDir = fs.mkdtempSync (path.join (os.tmpdir (), 'h141g07-'));
    const full = path.join (tmpDir, relPath);
    fs.mkdirSync (path.dirname (full), { 'recursive': true });
    fs.writeFileSync (full, code);
    try {
        return makeTranspiler ().transpileGoByPath (full).content;
    } finally {
        fs.rmSync (tmpDir, { 'recursive': true, 'force': true });
    }
}

describe ('H141-G07 Go test-tier concrete map and slice typing', () => {
    test ('skippedProperties and string-keyed assert helpers emit native map membership', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function assertLess (exchange: any, skippedProperties: object, method: string, entry: object, key: any, compareTo: any) {
    if (key in skippedProperties) {
        return;
    }
    if (!('foo' in skippedProperties)) {
        return;
    }
}
function assertSymbolInMarkets (exchange: any, skippedProperties: object, method: string, symbol: string) {
    assert ((exchange.markets !== undefined) && (symbol in exchange.markets));
}
`);
        expect (out).toContain ('skippedProperties map[string]any');
        expect (out).toContain ('key string');
        expect (out).toContain ('_, ok := skippedProperties[key]; ok');
        expect (out).toContain ('_, ok := skippedProperties["foo"]; !ok');
        expect (out).toContain ('symbol string');
        expect (out).toContain ('_, hasIn1 := exchange.Markets[symbol]');
        expect (out).not.toContain ('InOp(');
        expect (out).not.toContain ('func() bool');
    });

    test ('exchange map fields and testMainClass map fields emit native map membership', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    checkedPublicTests: any = {};
    testFiles: any = {};
    loadCredentialsFromEnv (exchange: any) {
        const envVars = getEnvVars ();
        const k = 'KEY';
        if (k in envVars) {
            return envVars[k];
        }
        return undefined;
    }
    testMethod (methodName: string, exchange: any) {
        if (methodName in this.checkedPublicTests) {
            return;
        }
        if (!(methodName in this.testFiles)) {
            return;
        }
        const supported = (methodName in exchange.has) && (exchange.has[methodName] !== undefined);
        if (supported) {
            return;
        }
    }
}
`);
        expect (out).toContain ('CheckedPublicTests map[string]any');
        expect (out).toContain ('TestFiles          map[string]any');
        expect (out).toContain ('var envVars map[string]any = GetEnvVars()');
        expect (out).toContain ('_, ok := envVars[k]; ok');
        expect (out).toContain ('_, ok := this.CheckedPublicTests[methodName]; ok');
        expect (out).toContain ('_, ok := this.TestFiles[methodName]; !ok');
        expect (out).toContain ('_, hasIn3 := exchange.Has[methodName]');
        expect (out).toContain ('var supported bool =');
        expect (out).not.toContain ('InOp(');
        expect (out).not.toContain ('func() bool');
    });

    test ('handle*AndParams destructured params emit native map membership and direct bool pair', () => {
        const out = transpileTestFile ('ts/src/test/base/test.handleMethods.ts', `
function helperTestHandleTypedOptions () {
    const exchange = new Exchange ();
    const [ marketType1, params1 ] = exchange.handleMarketTypeAndParams ('fetchX', {}, {}, 'spot');
    assert (!('defaultType' in params1));
    const [ boolNumber, params6 ] = exchange.handleOptionBoolAndParams ({ 'boolNumber': 1 }, 'fetchX', 'boolNumber', false);
    assert (boolNumber === true);
    assert (!('boolNumber' in params6));
}
`);
        expect (out).toContain ('boolNumber, params6 := exchange.HandleOptionBoolAndParams(');
        expect (out).toContain ('_, hasIn1 := params1["defaultType"]');
        expect (out).toContain ('_, hasIn2 := params6["boolNumber"]');
        expect (out).not.toContain ('InOp(');
        expect (out).not.toContain ('TupleSlice(');
        expect (out).not.toContain ('func() bool');
    });

    test ('ArrayCache and OrderBook sides emit native len() and Len()', () => {
        const out = transpileTestFile ('ts/src/pro/test/base/test.orderBook.ts', `
function testWsOrderBook () {
    const cache = new ArrayCacheBySymbolById ();
    assert (cache.length === 0);
    const noopDeltas = new IndexedOrderBook ({}, 2);
    assert (noopDeltas['bids'].length === 2);
    assert (noopDeltas['asks'].length === 1);
    const desyncBook = new OrderBook ({}, 3);
    const desyncSides = [ desyncBook['bids'], desyncBook['asks'] ];
    for (let i = 0; i < desyncSides.length; i++) {
        const side = desyncSides[i];
        for (let k = 0; k < side.length; k++) {
            const row = side[k];
            assert (row.length >= 2);
        }
    }
}
`);
        expect (out).toContain ('len(cache.ToArray())');
        expect (out).toContain ('noopDeltas.Bids.Len()');
        expect (out).toContain ('noopDeltas.Asks.Len()');
        expect (out).toContain ('var desyncSides [][][]any = [][][]any{desyncBook.Bids.GetData(), desyncBook.Asks.GetData()}');
        expect (out).toContain ('var side [][]any = desyncSides[i]');
        expect (out).toContain ('var row []any = side[k]');
        expect (out).toContain ('len(side)');
        expect (out).toContain ('len(row)');
        expect (out).not.toContain ('GetArrayLength(');
    });

    test ('slice-typed test calls, parameters, and watch list responses emit native len()', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/test.watchOrders.ts', `
async function testWatchOrders (exchange: any, skippedProperties: object, symbol: string) {
    let response = undefined;
    try {
        response = await exchange.watchOrders (symbol);
    } catch (e) {
    }
    for (let i = 0; i < response.length; i++) {
    }
}
function fetchTickersHelperTest (exchange: any, skippedProperties: object, argSymbols: any, argParams: any) {
    if ((argSymbols !== undefined) && (argSymbols.length === 1)) {
        return;
    }
    const cache = exchange.getFetchCache ();
    const n = cache.length + exchange.symbols.length;
    return n;
}
`);
        expect (out).toContain ('var response []any = nil');
        expect (out).toContain ('len(response)');
        // H141-G05 concretely types fetchTickersHelperTest argSymbols as []string and GetFetchCache as []map[string]any
        expect (out).toContain ('argSymbols []string');
        expect (out).toContain ('len(argSymbols)');
        expect (out).toContain ('var cache []map[string]any = exchange.GetFetchCache()');
        expect (out).toContain ('len(cache)');
        expect (out).toContain ('len(exchange.Symbols)');
        expect (out).not.toContain ('GetArrayLength(');
    });

    test ('validateTickerExceptionForPercentage, getActiveMarkets, and tbfeCheckExtended emit native types', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function getActiveMarkets (exchange: any) {
    return exchange.filterBy (exchange.markets, 'active', true);
}
function validateTickerExceptionForPercentage (ex: any, exchange: any, ticker: any) {
    const symbol = exchange.safeString (ticker, 'symbol');
    if (symbol !== undefined) {
        if ((exchange.markets === undefined) || !(symbol in exchange.markets)) {
            return;
        }
    }
}
function tbfeCheckExtended (extended: any, hasSub: any) {
    if (hasSub) {
        assert ('sub' in extended);
    }
}
`);
        expect (out).toContain ('func GetActiveMarkets(exchange any) []any');
        expect (out).toContain ('var symbol *string = exchange.SafeString(ticker, "symbol")');
        expect (out).toContain ('_, ok := exchange.Markets[*symbol]');
        expect (out).toContain ('func TbfeCheckExtended(extended map[string]any, hasSub any)');
        expect (out).toContain ('_, hasIn1 := extended["sub"]');
        expect (out).not.toContain ('InOp(');
        expect (out).not.toContain ('func() bool');
    });

    test ('negative: non-test library file and untyped any locals keep fallback helpers', () => {
        const out = transpileTestFile ('ts/src/sample.ts', `
class sample {
    foo (skippedProperties: any, items: any) {
        if ('x' in skippedProperties) {
            return items.length;
        }
        return 0;
    }
}
`);
        expect (out).toContain ('InOp(skippedProperties, "x")');
        expect (out).toContain ('GetArrayLength(items)');
        expect (out).not.toContain ('skippedProperties map[string]any');
    });
});
