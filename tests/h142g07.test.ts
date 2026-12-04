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
    const tmpDir = fs.mkdtempSync (path.join (os.tmpdir (), 'h142g07-'));
    const full = path.join (tmpDir, relPath);
    fs.mkdirSync (path.dirname (full), { 'recursive': true });
    fs.writeFileSync (full, code);
    try {
        return makeTranspiler ().transpileGoByPath (full).content;
    } finally {
        fs.rmSync (tmpDir, { 'recursive': true, 'force': true });
    }
}

describe ('H142-G07 Go test-tier concrete Add and GetValue elimination', () => {
    test ('BaseExchange stringToBase16, checkProxySettings, and removeRepeatedElementsFromArray emit concrete return types', () => {
        const out = transpileTestFile ('ts/src/base/Exchange.ts', `
class Exchange {
    stringToBase16 (str: any) {
        return '0x' + this.binaryToBase16 (this.base64ToBinary (this.stringToBase64 (str)));
    }
    checkProxySettings (url: any = undefined) {
        return [ url, undefined, undefined ];
    }
    removeRepeatedElementsFromArray (input: any[], fallbackToTimestamp: boolean) {
        return input;
    }
}
`);
        expect (out).toContain ('StringToBase16(str any) string');
        expect (out).toContain ('CheckProxySettings(optionalArgs ...any) []any');
        expect (out).toContain ('RemoveRepeatedElementsFromArray(');
        expect (out).toContain (') []any {');
    });

    test ('logTemplate, stringValue, and string concat chains emit native Go + without Add', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function logTemplate (exchange: any, method: any, entry: any) {
    const id = (exchange !== undefined) ? exchange.id : 'undefined';
    const methodString = (method !== undefined) ? method : 'undefined';
    const entryString = (exchange !== undefined && entry !== undefined) ? exchange.json (entry) : '';
    return ' <<< ' + id + ' ' + methodString + ' ::: ' + entryString + ' >>> ';
}
function stringValue (value: any) {
    let stringVal: any = undefined;
    if (typeof value === 'string') {
        stringVal = value;
    } else if (value === undefined) {
        stringVal = 'undefined';
    } else {
        stringVal = value.toString ();
    }
    return stringVal;
}
function assertDemo (exchange: any, method: any, entry: any) {
    const logText = logTemplate (exchange, method, entry);
    const iso = exchange.iso8601 (123);
    assert (entry !== undefined, 'missing value: ' + iso + logText);
    assert (true, 'raw ' + stringValue (entry) + ' ' + exchange.json (entry) + logText);
}
`);
        expect (out).toContain ('func LogTemplate(exchange any, method any, entry any) string');
        expect (out).toContain ('func StringValue(value any) string');
        expect (out).toContain ('var logText string = LogTemplate(exchange, method, entry)');
        expect (out).toContain ('var iso *string = exchange.Iso8601(123)');
        expect (out).not.toContain ('Add(');
    });

    test ('test parameter map/slice aliases and exchange map properties emit native indexing without GetValue', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.market.ts', `
function testMarket (exchange: any, skippedProperties: object, method: any, market: any) {
    const spot = market['spot'];
    const isPrediction = (market['type'] === 'prediction');
    const hasSpot = (exchange.has['spot'] !== undefined) && (exchange.has['spot'] !== false);
    const m = exchange.market ('BTC/USDT');
    const active = m['active'];
    assert (spot || isPrediction || hasSpot || active, 'type: ' + market['type']);
}
`);
        expect (out).toContain ('marketMap, _ := market.(map[string]any)');
        expect (out).toContain ('marketMap["spot"]');
        expect (out).toContain ('exchange.Has["spot"]');
        expect (out).toContain ('var m map[string]any = exchange.Market(');
        expect (out).toContain ('m["active"]');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('Add(');
    });

    test ('nested cache, orderBook, extend, and urls reads hoist comma-ok bindings without GetValue', () => {
        const out = transpileTestFile ('ts/src/pro/test/base/test.cache.ts', `
function testCache () {
    const cachePartial = new ArrayCacheBySymbolById ();
    cachePartial.append ({ 'symbol': 'BTC/USDT', 'id': 'a1', 'status': 'closed' });
    assert (cachePartial[0]['status'] === 'closed');
    assert (cachePartial.toArray ()[0]['status'] === 'closed');
    const noopDeltas = new IndexedOrderBook ({ 'bids': [], 'asks': [] }, 2);
    assert (noopDeltas['bids'][0] !== undefined);
}
`);
        expect (out).toContain ('cachePartial.ToArray()[0].(map[string]any)');
        expect (out).toContain ('noopDeltas.Bids.GetData()[0]');
        expect (out).not.toContain ('GetValue(');
    });

    test ('SafeDict, SafeList, parseJson dict, reqHeaders, and testMainClass map fields avoid GetValue and Add', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    skippedMethods: any = {};
    getLastRequestUrl (exchange: any) {
        const fetchCache = exchange.getFetchCache ();
        let url = '';
        if (fetchCache.length > 0) {
            const lastEntry = fetchCache[fetchCache.length - 1];
            const lastRequest = lastEntry['request'];
            if (lastRequest !== undefined) {
                url = exchange.safeString (lastRequest, 'url', '');
            }
        }
        return url;
    }
    checkHelper (exchange: any) {
        this.skippedMethods = exchange.safeDict ({}, 'methods', {});
        const mName = 'fetchOrders';
        const v = this.skippedMethods[mName];
        let reqHeaders: any = {};
        reqHeaders = (exchange.last_request_headers !== undefined) ? exchange.last_request_headers : {};
        assert (reqHeaders['X-Test'] === 'ok', 'header mismatch');
        let request: any = {};
        request = exchange.parseJson (exchange.last_request_body);
        assert (request['builderId'] === '1', 'builderId: ' + request['builderId']);
        const items = exchange.safeList (request, 'items', []);
        for (let i = 0; i < items.length; i++) {
            const row = items[i];
            assert (row !== undefined, 'row');
        }
        const u = 'url: ' + this.getLastRequestUrl (exchange);
        return [ v, u ];
    }
}
`);
        expect (out).toContain ('SkippedMethods map[string]any');
        expect (out).toContain ('this.SkippedMethods[mName]');
        expect (out).toContain ('var reqHeaders map[string]any = map[string]any{}');
        expect (out).toContain ('reqHeaders["X-Test"]');
        expect (out).toContain ('var request map[string]any = map[string]any{}');
        expect (out).toContain ('request["builderId"]');
        expect (out).toContain ('items, _ := exchange.SafeList(request, "items", []any{}).([]any)');
        expect (out).toContain ('items[i]');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('Add(');
    });

    test ('negative: non-test exchange code does not receive test-tier fmt.Sprint or param map aliases', () => {
        const out = transpileTestFile ('ts/src/binance.ts', `
class binance {
    demo (entry: any, extra: any) {
        const v = entry['code'];
        return 'prefix-' + extra;
    }
}
`);
        expect (out).not.toContain ('entryMap');
        expect (out).not.toContain ('fmt.Sprint(');
    });

    test ('test urls nested read, as-cast param reads, checkProxySettings destructuring, and any-slice loops avoid GetValue and Add', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.demo.ts', `
function testDemo (exchange: any, entry: any) {
    const code = (entry as any)['code'];
    let market: any = undefined;
    if (code !== undefined) {
        market = exchange.market (code);
    }
    assert (market !== undefined && market['active'] === true, 'active');
    const [ httpProxy, httpsProxy, socksProxy ] = exchange.checkProxySettings ();
    assert (httpProxy !== undefined || httpsProxy !== undefined || socksProxy !== undefined, 'proxy');
    assert (exchange.urls['api']['public'] === 'https://a', 'url: ' + exchange.urls['api']['public']);
}
async function testLoop (exchange: any, response: any) {
    for (let i = 0; i < response.length; i++) {
        assert (response[i] !== undefined, 'item');
    }
}
`);
        expect (out).toContain ('entryMap, _ := entry.(map[string]any)');
        expect (out).toContain ('entryMap["code"]');
        expect (out).toContain ('var market map[string]any = nil');
        expect (out).toContain ('market["active"]');
        expect (out).toContain ('httpProxyhttpsProxysocksProxySlice := exchange.CheckProxySettings()');
        expect (out).toContain ('urlsMap1, _ := (exchange.Urls).(map[string]any)');
        expect (out).toContain ('fmt.Sprint(nestedMap');
        expect (out).toContain ('responseSlice, _ := response.([]any)');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('Add(');
    });

    test ('BaseExchange return types and Exchange/base/test.orderBook.ts fmt.Sprint', () => {
        const baseOut = transpileTestFile ('ts/src/base/Exchange.ts', `
export class BaseExchange {
    checkProxySettings (url: any = undefined): any {
        return [ url, undefined, undefined ];
    }
    stringToBase16 (str: any): any {
        return '0x' + str;
    }
    removeRepeatedElementsFromArray (input: any[], fallbackToTimestamp: boolean = true): any {
        return input;
    }
}
`);
        expect (baseOut).toContain ('func (this *BaseExchange) CheckProxySettings(optionalArgs ...any) []any');
        expect (baseOut).toContain ('func (this *BaseExchange) StringToBase16(str any) string');
        expect (baseOut).toContain ('func (this *BaseExchange) RemoveRepeatedElementsFromArray(input any, fallbackToTimestamp bool) []any');
        const obOut = transpileTestFile ('ts/src/test/Exchange/base/test.orderBook.ts', `
function testOrderBook (exchange: any, orderbook: any) {
    const bids = exchange.safeList (orderbook, 'bids', []);
    const firstBid = exchange.safeString (bids[0], 0);
    assert (firstBid !== undefined, 'bid: ' + firstBid);
}
`);
        // H142-G06 types exchange.safeString as *string so H142-G07 emits nil-guarded *firstBid without fmt.Sprint
        expect (obOut).toContain ('var firstBid *string = exchange.SafeString(bids[0], 0)');
        expect (obOut).toContain ('firstBidStr1 = *firstBid');
        expect (obOut).not.toContain ('Add(');
    });

    test ('unique per-function hoist names, stringValue else-if, multi-line safeList, nil-guarded *string derefs, predictionEvents', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function stringValue (value: any) {
    let stringVal = '';
    if (typeof value === 'string') {
        stringVal = value;
    } else if (value === undefined) {
        stringVal = 'undefined';
    } else {
        stringVal = value.toString ();
    }
    return stringVal;
}
function multiHoist (exchange: any, arr: any[]) {
    const res = exchange.removeRepeatedElementsFromArray (arr, false);
    assert (res[0]['uniq'] === 'a');
    assert (res[1]['uniq'] === 'b');
    const orders = exchange.safeList ({
        'orders': arr,
    }, 'orders', []);
    assert (orders.length > 0);
}
function assertDictionaryResponse (exchange: any, method: string, response: any, hint: string | undefined = undefined) {
    let hintText = '';
    if (hint !== undefined) {
        hintText = ' ' + hint;
    }
    return hintText;
}
`);
        expect (out).not.toContain ('else else');
        expect (out).toContain ('} else if IsEqual(value, nil) {');
        expect (out).toContain ('var nestedMap1 map[string]any');
        expect (out).toContain ('var nestedMap2 map[string]any');
        expect (out).toContain ('orders, _ := exchange.SafeList(');
        expect (out).toContain ('.([]any)');
        expect (out).toContain ('hintText = " " + *hint');
        expect (out).not.toContain ('Add(');
        expect (out).not.toContain ('GetValue(');
        const mainOut = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    assertStaticError (cond: boolean, message: string, calculatedOutput: any, storedOutput: any, key: Str = undefined) {
        let errorMessage = message;
        if (key !== undefined) {
            errorMessage = '[' + key + ']';
        }
        assert (cond, errorMessage);
    }
    initOfflineExchange (exchangeName: string) {
        let predictionEvents = undefined;
        if (predictionEvents !== undefined) {
            for (let i = 0; i < predictionEvents.length; i++) {
                assert (predictionEvents[i] !== undefined);
            }
        }
    }
    varToString (obj: any = undefined) {
        let newString: Str = undefined;
        if (obj === undefined) {
            newString = 'undefined';
        } else {
            newString = jsonStringify (obj);
        }
        return newString;
    }
}
`);
        expect (mainOut).toContain ('var errorMessage string = fmt.Sprint(message)');
        expect (mainOut).toContain ('errorMessage = "[" + *key + "]"');
        expect (mainOut).toContain ('var predictionEvents []any = nil');
        expect (mainOut).toContain ('newStringBytes, _ := json.Marshal(obj)');
        expect (mainOut).toContain ('newString = string(newStringBytes)');
        expect (mainOut).not.toContain ('JsonStringify(');
        expect (mainOut).not.toContain ('Add(');
        expect (mainOut).not.toContain ('GetValue(');
        const baseUrlsOut = transpileTestFile ('ts/src/test/base/test.afterConstructor.ts', `
function helperTestSandboxState (exchange: Exchange) {
    assert (exchange.urls['api']['public'] === 'https://testnet.org');
}
`);
        expect (baseUrlsOut).toContain ('nestedMap1, _ := exchange.Urls["api"].(map[string]any)');
        expect (baseUrlsOut).not.toContain ('(exchange.Urls).(map[string]any)');
    });
});
