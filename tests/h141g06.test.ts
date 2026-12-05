import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('H141-G06 Go test map/string typing (AddElementToObject, ObjectKeys, StartsWith)', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler, undefined, { isRoundNumber: [ 0 ] });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileTestFile(relPath: string, code: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h141g06-'));
        try {
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, code);
            return makeTranspiler().transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('exchange.options, exchange.safeMarket, and omit-rebound format emit native map writes', () => {
        const out = transpileTestFile('ts/src/test/base/test.handleMethods.ts', `
function helperTestHandleMarketTypeAndParams () {
    const exchange = new ccxt.Exchange ({ 'id': 'sample' });
    const market = exchange.safeMarket ('TEST1/TEST2');
    market['type'] = 'spot';
    exchange.options['defaultType'] = undefined;
}
`);
        expect(out).toContain('var market map[string]any = exchange.SafeMarket("TEST1/TEST2")');
        expect(out).toContain('market["type"] = "spot"');
        expect(out).toContain('exchange.Options["defaultType"] = nil');
        expect(out).not.toContain('AddElementToObject(');

        const marketOut = transpileTestFile('ts/src/test/Exchange/base/test.market.ts', `
function testMarket (exchange, skippedProperties, method, market) {
    let format = { 'id': 'btcusd' };
    if ('quanto' in market) {
        format['quanto'] = false;
    }
    if (exchange.safeString (market, 'type') === 'prediction') {
        format = exchange.omit (format, [ 'symbol' ]);
    }
    return format;
}
`);
        expect(marketOut).toContain('format["quanto"] = false');
        expect(marketOut).toContain('format = exchange.OmitDict(format, []any{"symbol"})');
        expect(marketOut).not.toContain('AddElementToObject(');
    });

    test('exchange.clone on map, map-key string locals, and map-element write keys go native', () => {
        const cloneOut = transpileTestFile('ts/src/test/base/test.clone.ts', `
function testClone () {
    const exchange = new ccxt.Exchange ({});
    const orig = { 'x': 1 };
    const cloned = exchange.clone (orig);
    cloned['x'] = 999;
    const emptyClone = exchange.clone ({});
    assert (Object.keys (emptyClone).length === 0);
    emptyClone['k'] = 'v';
}
`);
        expect(cloneOut).toContain('var cloned map[string]any = exchange.CloneMap(orig)');
        expect(cloneOut).toContain('cloned["x"] = 999');
        expect(cloneOut).toContain('var emptyClone map[string]any = exchange.CloneMap(map[string]any{})');
        expect(cloneOut).toContain('len(emptyClone) == 0');
        expect(cloneOut).toContain('emptyClone["k"] = "v"');
        expect(cloneOut).not.toContain('AddElementToObject(');
        expect(cloneOut).not.toContain('ObjectKeys(');

        const conflictOut = transpileTestFile('ts/src/test/Exchange/test.fetchCurrencies.ts', `
function detectCurrencyConflicts (exchange, currencyValues) {
    const ids = {};
    const keys = Object.keys (currencyValues);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const currency = exchange.safeDict (currencyValues, key, {});
        const code = currency['code'];
        if (!(code in ids)) {
            ids[code] = currency['id'];
        } else {
            const isDifferent = ids[code] !== currency['id'];
            assert (!isDifferent, 'diff ' + code + ' ' + ids[code]);
        }
    }
}
`);
        expect(conflictOut).toContain('var code string = *exchange.SafeString(currency, "code", "")');
        expect(conflictOut).toContain('ids[code] = currency["id"]');
        expect(conflictOut).not.toContain('AddElementToObject(');

        const marketsOut = transpileTestFile('ts/src/test/tests.ts', `
class testMainClass {
    getMarketsFromExchange (exchange, spot = true) {
        const res = {};
        const markets = exchange.markets;
        const keys = Object.keys (markets);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const market = exchange.safeDict (markets, key, {});
            if (spot && market['spot']) {
                res[market['symbol']] = market;
            }
        }
        return res;
    }
}
`);
        expect(marketsOut).toContain('res[*exchange.SafeString(market, "symbol", "")] = market');
        expect(marketsOut).not.toContain('AddElementToObject(');
    });

    test('untyped any receiver or any map key without exchange stays AddElementToObject (negative)', () => {
        const out = transpileTestFile('ts/src/test/base/test.clone.ts', `
function testUntyped (target: any, market: any) {
    target['x'] = 999;
    const ids = {};
    const code = market['code'];
    ids[code] = '1';
}
`);
        expect(out).toContain('AddElementToObject(target, "x", 999)');
        expect(out).toContain('AddElementToObject(ids, code, "1")');
    });

    test('Object.keys on exchange map fields, cache.hashmap, testFiles, and keysort maps go native', () => {
        const featOut = transpileTestFile('ts/src/test/Exchange/test.features.ts', `
async function testFeatures (exchange, skippedProperties) {
    const features = exchange.features;
    const keys = Object.keys (features);
    for (let i = 0; i < keys.length; i++) {
        const marketType = keys[i];
        const value = exchange.safeDict (features, marketType);
        if (value === undefined) {
            continue;
        }
        const subKeys = Object.keys (value);
        for (let j = 0; j < subKeys.length; j++) {
            const subKey = subKeys[j];
            const subValue = exchange.safeDict (value, subKey);
            if (subValue !== undefined) {
                testFeaturesInner (exchange, skippedProperties, subValue);
            }
        }
    }
}
function testFeaturesInner (exchange, skippedProperties, featureObj) {
    const featureKeys = Object.keys (featureObj);
    const allMethods = Object.keys (exchange.has);
    return [ featureKeys, allMethods ];
}
`);
        expect(featOut).toContain('var features map[string]any = exchange.Features');
        expect(featOut).toContain('value, _ := features[marketType].(map[string]any)');
        expect(featOut).toContain('subValue, _ := value[subKey].(map[string]any)');
        expect(featOut).toContain('func TestFeaturesInner(exchange any, skippedProperties any, featureObj map[string]any)');
        expect(featOut).toContain('for objectKey := range exchange.Has');
        expect(featOut).not.toContain('ObjectKeys(');

        const cacheOut = transpileTestFile('ts/src/pro/test/base/test.cache.ts', `
function testCache () {
    const cacheEvictBuckets = new ArrayCacheBySymbolById (3);
    const bucketKeys = Object.keys (cacheEvictBuckets.hashmap);
    return bucketKeys;
}
`);
        expect(cacheOut).toContain('for objectKey := range cacheEvictBuckets.Hashmap');
        expect(cacheOut).not.toContain('ObjectKeys(');

        const keysortOut = transpileTestFile('ts/src/test/base/test.keysort.ts', `
function testKeysort () {
    const exchange = new ccxt.Exchange ({});
    const unsorted = { 'b': 2, 'a': 1 };
    const expected = { 'a': 1, 'b': 2 };
    const result = exchange.keysort (unsorted);
    assertDeepEqual (exchange, undefined, 'testKeysort', Object.keys (result), Object.keys (expected));
}
`);
        expect(keysortOut).toContain('import "maps"');
        expect(keysortOut).toContain('import "slices"');
        expect(keysortOut).toContain('slices.Collect(maps.Keys(result))');
        expect(keysortOut).toContain('slices.Collect(maps.Keys(expected))');
        expect(keysortOut).not.toContain('ObjectKeys(');
    });

    test('testMainClass map fields, loadStaticData, countSignificantKeys, runTests, and fetchCurrencies go native', () => {
        const mainOut = transpileTestFile('ts/src/test/tests.ts', `
class testMainClass {
    checkedPublicTests: Dict = {};
    testFiles: Dict = {};
    publicTests: Dict = {};
    loadStaticData (folder: string) {
        const result: Dict = {};
        return result;
    }
    countSignificantKeys (exchange, target, otherKeys) {
        const keys = Object.keys (target);
        return keys.length;
    }
    async runTests (exchange, tests, isPublicTest) {
        const testNames = Object.keys (tests);
        return testNames;
    }
    testMethod (methodName: string) {
        this.checkedPublicTests[methodName] = true;
        assert (Object.keys (this.testFiles).length > 0);
        const names = Object.keys (this.testFiles);
        const staticData = this.loadStaticData ('a');
        const exchanges = Object.keys (staticData);
        return [ names, exchanges ];
    }
}
`);
        expect(mainOut).toContain('CheckedPublicTests map[string]any');
        expect(mainOut).toContain('TestFiles          map[string]any');
        expect(mainOut).toContain('this.CheckedPublicTests[methodName] = true');
        expect(mainOut).toContain('len(this.TestFiles) > 0');
        expect(mainOut).toContain('for objectKey := range this.TestFiles');
        expect(mainOut).toContain('LoadStaticData(folder any) map[string]any');
        expect(mainOut).toContain('for objectKey := range staticData');
        expect(mainOut).toContain('CountSignificantKeys(exchange any, target map[string]any, otherKeys any)');
        expect(mainOut).toContain('RunTests(exchange any, tests map[string]any, isPublicTest any)');
        expect(mainOut).toContain('runTestsBody(ch chan any, exchange any, tests map[string]any, isPublicTest any)');
        expect(mainOut).not.toContain('import "maps"');
        expect(mainOut).not.toContain('import "slices"');
        expect(mainOut).not.toContain('AddElementToObject(');
        expect(mainOut).not.toContain('ObjectKeys(');

        const currOut = transpileTestFile('ts/src/test/Exchange/test.fetchCurrencies.ts', `
async function testFetchCurrencies (exchange, skippedProperties) {
    const currencies = await exchange.fetchCurrencies ();
    detectCurrencyConflicts (exchange, currencies);
}
function detectCurrencyConflicts (exchange, currencyValues) {
    const keys = Object.keys (currencyValues);
    return keys;
}
`);
        expect(currOut).toContain('func DetectCurrencyConflicts(exchange any, currencyValues map[string]any)');
        expect(currOut).toContain('for objectKey := range currencyValues');
        expect(currOut).not.toContain('ObjectKeys(');
    });

    test('Object.keys on untyped any stays ObjectKeys (negative)', () => {
        const out = transpileTestFile('ts/src/test/Exchange/base/test.sample.ts', `
function testSample (entry: any) {
    const keys = Object.keys (entry);
    return keys;
}
`);
        expect(out).toContain('ObjectKeys(entry)');
    });

    test('StartsWith on SafeString local, pre-jsonParse string, and dual typeof-string guard goes native', () => {
        const out = transpileTestFile('ts/src/test/tests.ts', `
class testMainClass {
    testBroker (exchange, req) {
        const spotId = 'x-spot';
        const cid = exchange.safeString (req, 'clientOrderId');
        assert (cid.startsWith (spotId), 'bad: ' + cid + ' vs ' + spotId);
        const cid2 = exchange.safeString (req, 'clientAlgoId');
        assert (cid2.startsWith (spotId) === true, 'bad2: ' + cid2 + ' vs ' + spotId);
    }
    urlencodedToDict (url: string) {
        const parts = url.split ('&');
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            const keyValue = part.split ('=');
            const keysLength = keyValue.length;
            if (keysLength !== 2) {
                continue;
            }
            let value: any = keyValue[1];
            if ((value !== undefined) && (value.startsWith ('[') || value.startsWith ('{'))) {
                value = jsonParse (value);
            }
            return value;
        }
        return undefined;
    }
    assertInner (exchange, newOutput: any, storedOutput: any) {
        if ((typeof storedOutput === 'string') && (typeof newOutput === 'string') && storedOutput.startsWith ('{') && newOutput.startsWith ('{')) {
            storedOutput = exchange.parseJson (storedOutput);
            newOutput = exchange.parseJson (newOutput);
        }
        return [ storedOutput, newOutput ];
    }
}
`);
        expect(out).toContain('var cid *string = exchange.SafeString(req, "clientOrderId")');
        expect(out).toContain('(cid != nil && strings.HasPrefix(*cid, spotId))');
        expect(out).toContain('var cid2 *string = exchange.SafeString(req, "clientAlgoId")');
        expect(out).toContain('(cid2 != nil && strings.HasPrefix(*cid2, spotId))');
        expect(out).toContain('strings.HasPrefix(keyValue[1], "[")');
        expect(out).toContain('strings.HasPrefix(keyValue[1], "{")');
        expect(out).toContain('storedOutputStr, isStr := storedOutput.(string)');
        expect(out).toContain('newOutputStr, isStr2 := newOutput.(string)');
        expect(out).toContain('strings.HasPrefix(storedOutputStr, "{") && strings.HasPrefix(newOutputStr, "{")');
        expect(out).not.toContain('StartsWith(');
    });

    test('safeDict on any feeding Object.keys, Object.keys(obj[key]), element-read StartsWith, and or-StartsWith go native without EvalTruthy', () => {
        const objKeysOut = transpileTestFile('ts/src/test/Exchange/base/test.market.ts', `
function testMarket (exchange, market: any) {
    const precisionKeys = Object.keys (market['precision']);
    const limits = exchange.safeDict (market, 'limits', {});
    const limitsKeys = Object.keys (limits);
    const headers = exchange.safeDict (market, 'headers');
    if (headers !== undefined) {
        const headerKeys = Object.keys (headers);
        return [ precisionKeys, limitsKeys, headerKeys ];
    }
    return [ precisionKeys, limitsKeys ];
}
`);
        expect(objKeysOut).toContain('if objectEntry, ok := exchange.SafeDict(market, "precision").(map[string]any); ok {');
        expect(objKeysOut).toContain('limits, _ := exchange.SafeDict(market, "limits", map[string]any{}).(map[string]any)');
        expect(objKeysOut).toContain('for objectKey := range limits');
        expect(objKeysOut).toContain('headers, _ := exchange.SafeDict(market, "headers").(map[string]any)');
        expect(objKeysOut).toContain('for objectKey := range headers');
        expect(objKeysOut).not.toContain('ObjectKeys(');

        const swOut = transpileTestFile('ts/src/test/tests.ts', `
class testMainClass {
    assertStaticRequestOutput (exchange, type, storedOutput: any, newOutput: any) {
        if (type === 'both') {
            if ((storedOutput.startsWith ('{') === true) || (storedOutput.startsWith ('[') === true)) {
                storedOutput = jsonParse (storedOutput);
            } else {
                storedOutput = this.urlencodedToDict (storedOutput);
            }
        }
        return storedOutput;
    }
    testIds (req: any, query: any) {
        const exchange = this.initOfflineExchange ('binance');
        const spotId = 'x-spot';
        const sapiCid = exchange.safeString (req, 'sapiCid');
        assert ((sapiCid !== undefined) && (sapiCid.startsWith (spotId)), 'sapi');
        const cid = req['newClientOrderId'];
        assert (cid.startsWith (spotId) === true, 'bad: ' + cid + ' ' + spotId);
        assert (cid.startsWith (spotId.toString ()) === true, 'bad2');
        let labelCid: Str = undefined;
        try {
            labelCid = query['label'];
        } catch (e) {
            labelCid = query['label'];
        }
        assert (labelCid !== undefined && labelCid.startsWith (spotId + '-') === true, 'label: ' + labelCid);
        let weexCid = req['a'];
        assert (weexCid.startsWith (spotId) === true, 'weex1: ' + weexCid);
        weexCid = req['b'];
        assert (weexCid.startsWith (spotId) === true, 'weex2: ' + weexCid);
    }
}
`);
        expect(swOut).toContain('storedOutputStr, isStr := storedOutput.(string)');
        expect(swOut).toContain('if isStr && (strings.HasPrefix(storedOutputStr, "{") || strings.HasPrefix(storedOutputStr, "["))');
        expect(swOut).toContain('var cid *string = exchange.SafeString(req, "newClientOrderId")');
        expect(swOut).toContain('var labelCid *string = nil');
        expect(swOut).toContain('labelCid = exchange.SafeString(query, "label")');
        expect(swOut).toContain('var weexCid *string = exchange.SafeString(req, "a")');
        expect(swOut).toContain('weexCid = exchange.SafeString(req, "b")');
        expect(swOut).not.toContain('StartsWith(');
        expect(swOut).not.toContain('EvalTruthy(');
    });

    test('StartsWith on unguarded any stays StartsWith (negative)', () => {
        const out = transpileTestFile('ts/src/test/tests.ts', `
class testMainClass {
    testAny (req: any) {
        const cid = req['clientOrderId'];
        return cid.startsWith ('abc');
    }
}
`);
        expect(out).toContain('StartsWith(cid, "abc")');
    });
});
