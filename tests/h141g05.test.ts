import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('Go test helper native typing (MapTyped, ObjectValues, SafeBoolPtr, TupleSlice, callDynamically, JsonStringify, GetArgStringPtr)', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileFile(relPath: string, source: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h141g05-'));
        try {
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, source);
            const t = makeTranspiler();
            return t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('MapTyped: exchange.fetchCache and await exchange.fetchLedger type as []map[string]any without MapTyped', () => {
        const out = transpileFile('ts/src/test/tests.ts', `
            type Dict = Record<string, any>;
            class Exchange {
                getFetchCache (): Dict[] { return []; }
                safeString (o: any, k: string, d?: string): string | undefined { return undefined; }
            }
            class testMainClass {
                getLastRequestUrl (exchange: Exchange) {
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
            }
        `);
        expect(out).toContain('var fetchCache []map[string]any = exchange.GetFetchCache()');
        expect(out).toContain('if len(fetchCache) > 0 {');
        expect(out).toContain('var lastEntry map[string]any = fetchCache[len(fetchCache) - 1]');
        expect(out).not.toContain('MapTyped(');

        const ledgerOut = transpileFile('ts/src/test/Exchange/test.fetchLedgerEntry.ts', `
            interface LedgerEntry { id?: string; }
            class Exchange {
                async fetchLedger (code: string): Promise<LedgerEntry[]> { return []; }
            }
            async function testFetchLedgerEntry (exchange: Exchange, code: string) {
                const items = await exchange.fetchLedger (code);
                const length = items.length;
                if (length > 0) {
                    const firstItem = items[0];
                    const id = firstItem['id'];
                    return id;
                }
                return undefined;
            }
        `);
        expect(ledgerOut).toContain('var items []map[string]any =');
        expect(ledgerOut).toContain('var firstItem map[string]any = items[0]');
        expect(ledgerOut).not.toContain('MapTyped(');
    });

    test('ObjectValues: native range loops for exchange.markets, safeDict, getMarketsFromExchange, fetchCurrencies, fetchMarkets, and watchTickers', () => {
        const out = transpileFile('ts/src/test/Exchange/test.loadMarkets.ts', `
            type Dict = Record<string, any>;
            class Exchange {
                markets: Dict = {};
                async fetchCurrencies (): Promise<Dict> { return {}; }
                async fetchMarkets (): Promise<any[]> { return []; }
                async watchTickers (symbols?: string[]): Promise<Dict> { return {}; }
                isDictionary (v: any): boolean { return true; }
            }
            async function sample (exchange: Exchange) {
                const allMarkets = Object.values (exchange.markets);
                const currencies = await exchange.fetchCurrencies ();
                const curValues = Object.values (currencies);
                const markets = await exchange.fetchMarkets ();
                const mktValues = Object.values (markets);
                let response: Dict = {};
                response = await exchange.watchTickers (undefined);
                const ok = exchange.isDictionary (response);
                const respValues = Object.values (response);
                return [ allMarkets.length, curValues.length, mktValues.length, ok, respValues.length ];
            }
        `);
        expect(out).toContain('if allMarketsMap := exchange.Markets; allMarketsMap != nil {');
        expect(out).toContain('var currencies map[string]any =');
        expect(out).toContain('for _, objectValue := range currencies {');
        expect(out).toContain('var markets []any =');
        expect(out).toContain('for _, objectValue := range markets {');
        expect(out).toContain('var response map[string]any = map[string]any{}');
        expect(out).toContain('(response != nil)');
        expect(out).toContain('for _, objectValue := range response {');
        expect(out).not.toContain('ObjectValues(');

        const mainOut = transpileFile('ts/src/test/tests.ts', `
            type Dict = Record<string, any>;
            class Exchange {
                safeDict (o: any, k: string, d?: Dict): Dict { return {}; }
            }
            class testMainClass {
                getMarketsFromExchange (exchange: Exchange) {
                    const res: Dict = {};
                    return res;
                }
                check (exchange: Exchange, info: any) {
                    const currentTypeMarkets = this.getMarketsFromExchange (exchange);
                    const vals = Object.values (currentTypeMarkets);
                    const headers = exchange.safeDict (info, 'responseHeaders', {});
                    const headerValues = Object.values (headers);
                    return vals.length + headerValues.length;
                }
            }
        `);
        expect(mainOut).toContain('GetMarketsFromExchange(exchange any) map[string]any {');
        expect(mainOut).toContain('var currentTypeMarkets map[string]any = this.GetMarketsFromExchange(exchange)');
        expect(mainOut).toContain('for _, objectValue := range currentTypeMarkets {');
        expect(mainOut).toContain('var headers map[string]any = exchange.Extend(exchange.SafeDict(info, "responseHeaders", map[string]any{}))');
        expect(mainOut).toContain('for _, objectValue := range headers {');
        expect(mainOut).not.toContain('ObjectValues(');
    });

    test('ObjectValues negative: untyped any parameter keeps ObjectValues fallback', () => {
        const out = transpileFile('ts/src/test/Exchange/test.sample.ts', `
            function readAny (x: any) {
                const vals = Object.values (x);
                return vals.length;
            }
        `);
        expect(out).toContain('ObjectValues(x)');
    });

    test('SafeBoolPtr: test market Bool element reads stay unboxed with native nil and bool equality', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.market.ts', `
            type Bool = boolean | undefined;
            interface MarketInterface { spot?: Bool; linear?: Bool; inverse?: Bool; }
            function checkMarket (market: MarketInterface) {
                const spot = market['spot'];
                const linear = market['linear'];
                const inverse = market['inverse'];
                const a = (spot === true);
                const b = (linear === undefined) && (inverse !== undefined);
                const c = (linear !== inverse);
                return a || b || c;
            }
        `);
        expect(out).not.toContain('SafeBoolPtr(');
        // H142-G07 hoists marketMap for native map reads
        expect(out).toContain('var spot any = marketMap["spot"]');
        expect(out).toContain('spot == true');
        expect(out).toContain('linear == nil');
        expect(out).toContain('inverse != nil');
        expect(out).toContain('linear != inverse');
        expect(out).not.toContain('IsEqual(');
    });

    test('TupleSlice: test handleOptionBoolAndParams multi-line and single-line destructure directly without TupleSlice', () => {
        const out = transpileFile('ts/src/test/base/test.handleMethods.ts', `
            class Exchange {
                handleOptionBoolAndParams (p: any, m: string, k: string, d: boolean): [ boolean, any ] { return [ d, p ]; }
            }
            function assert (cond: any): void {}
            function testHandle (exchange: Exchange) {
                const [ uta, params2 ] = exchange.handleOptionBoolAndParams ({}, 'fetchX', 'uta', false);
                assert (uta);
                const [ boolNumber, params6 ] = exchange.handleOptionBoolAndParams ({
                    'boolNumber': 1,
                }, 'fetchX', 'boolNumber', false);
                assert (boolNumber === true);
                assert (params2 !== undefined && params6 !== undefined);
            }
        `);
        expect(out).toContain('uta, params2 := exchange.HandleOptionBoolAndParams(map[string]any{}, "fetchX", "uta", false)');
        expect(out).toContain('boolNumber, params6 := exchange.HandleOptionBoolAndParams(map[string]any{');
        expect(out).toContain('boolNumber == true');
        expect(out).toContain('params2 != nil');
        expect(out).toContain('params6 != nil');
        expect(out).not.toContain('IsEqual(');
        expect(out).not.toContain('TupleSlice(');
    });

    test('callDynamically: exchange[method](args) in test sources routes to CallExchangeMethodDynamically', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            class Exchange {}
            async function fetchDynamic (exchange: Exchange, method: string, symbol: string, since: number) {
                const r1 = await exchange[method] (symbol, since);
                return r1;
            }
        `);
        expect(out).toContain('<-CallExchangeMethodDynamically(exchange, method, []any{symbol, since})');
        expect(out).not.toContain('callDynamically(');
    });

    test('callDynamically negative: non-exchange receiver keeps callDynamically fallback', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.sample.ts', `
            async function callOther (obj: any, method: string, arg: any) {
                return await obj[method] (arg);
            }
        `);
        expect(out).toContain('callDynamically(method, arg)');
    });

    test('JsonStringify: routes through exchange.Json when exchange is bound and encoding/json json.Marshal otherwise', () => {
        const sharedOut = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            class Exchange {
                jsonStringifyWithNull (v: any): string { return ''; }
            }
            function deepEqual (exchange: Exchange, a: any, b: any) {
                return exchange.jsonStringifyWithNull (a) === exchange.jsonStringifyWithNull (b);
            }
        `);
        expect(sharedOut).toContain('exchange.Json(a) == exchange.Json(b)');
        expect(sharedOut).not.toContain('JsonStringify(');

        const mainOut = transpileFile('ts/src/test/tests.ts', `
            type Str = string | undefined;
            import { jsonStringify, jsonParse, assert } from './helpers';
            class Exchange { json (v: any): string { return ''; } }
            class testMainClass {
                checkConstructor (exchange: Exchange, sapiGet: any) {
                    assert (true, 'msg ' + jsonStringify (sapiGet));
                }
                assertStaticError (cond: any, message: any, calculatedOutput: any, storedOutput: any) {
                    const calculatedString = jsonStringify (calculatedOutput);
                    const storedString = jsonStringify (storedOutput);
                    assert (cond, calculatedString + storedString);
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
                wsRoundtrip (result: any) {
                    const unifiedResult = jsonParse (jsonStringify (result));
                    return unifiedResult;
                }
            }
        `);
        expect(mainOut).toContain('import "encoding/json"');
        // H142-G07 emits native spaced string concatenation
        expect(mainOut).toContain('"msg " + exchange.Json(sapiGet)');
        expect(mainOut).toContain('calculatedStringBytes, _ := json.Marshal(calculatedOutput)');
        expect(mainOut).toContain('var calculatedString string = string(calculatedStringBytes)');
        expect(mainOut).toContain('newStringBytes, _ := json.Marshal(obj)');
        expect(mainOut).toContain('unifiedResultBytes, _ := json.Marshal(result)');
        expect(mainOut).toContain('_ = json.Unmarshal(unifiedResultBytes, &unifiedResult)');
        expect(mainOut).not.toContain('JsonStringify(');
    });

    test('GetArgStringPtr: concrete *string params on testMainClass and ...string variadics on testSharedMethods', () => {
        const sharedOut = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            type Str = string | undefined;
            function assert (cond: any, msg?: any): void {}
            function assertDictionaryResponse (exchange: any, method: string, response: any, hint: Str = undefined) {
                let hintText = '';
                if (hint !== undefined) {
                    hintText = ' ' + hint;
                }
                assert (true, hintText);
            }
            function assertNonEmtpyArray (exchange: any, skippedProperties: any, method: string, entry: any, hint: Str = undefined) {
                let text = '';
                if (hint !== undefined) {
                    text = text + ' ' + hint;
                }
                assert (true, text);
            }
        `);
        expect(sharedOut).toContain('func AssertDictionaryResponse(exchange any, method any, response any, optionalArgs ...string) {');
        expect(sharedOut).toContain('func AssertNonEmtpyArray(exchange any, skippedProperties any, method any, entry any, optionalArgs ...string) {');
        expect(sharedOut).toContain('if len(optionalArgs) > 0 {');
        expect(sharedOut).toContain('hint = &optionalArgs[0]');
        expect(sharedOut).not.toContain('GetArgStringPtr(');

        const mainOut = transpileFile('ts/src/test/tests.ts', `
            type Str = string | undefined;
            class testMainClass {
                async init (exchangeId: any, symbolArgv: any, methodArgv: any) {
                    await this.initInner (exchangeId, symbolArgv, methodArgv);
                }
                async initInner (exchangeId: any, symbolArgv: any, methodArgv: any) {
                    await this.runStaticRequestTests (exchangeId, symbolArgv);
                    this.checkIfSpecificTestIsChosen (methodArgv);
                    const ex = initExchange (exchangeId, {}, false);
                    await this.startTest (ex, symbolArgv);
                }
                checkIfSpecificTestIsChosen (methodArgv: any) {
                    if (methodArgv !== undefined) {
                        return methodArgv.split (',');
                    }
                    return [];
                }
                async startTest (exchange: any, symbolArgv: any) {
                    await this.testExchange (exchange, symbolArgv);
                }
                async testExchange (exchange: any, providedSymbol: Str = undefined) {
                    return providedSymbol;
                }
                assertStaticError (cond: any, message: any, calculatedOutput: any, storedOutput: any, key: Str = undefined) {
                    if (key !== undefined) {
                        return '[' + key + ']';
                    }
                    return '';
                }
                loadStaticData (folder: any, targetExchange: Str = undefined) {
                    return targetExchange;
                }
                getNumberOfTestsFromExchange (exchange: any, exchangeData: any, testName: Str = undefined) {
                    return testName !== undefined ? 1 : 0;
                }
                assertNewAndStoredOutputInner (exchange: any, skipKeys: any, newOutput: any, storedOutput: any, strictTypeCheck = true, assertingKey: Str = undefined) {
                    const key: string = 'k';
                    this.assertStaticError (false, 'm', newOutput, storedOutput);
                    this.assertStaticError (false, 'm', newOutput, storedOutput, assertingKey);
                    if (strictTypeCheck) {
                        this.assertNewAndStoredOutputInner (exchange, skipKeys, newOutput, storedOutput, strictTypeCheck, key);
                        this.assertNewAndStoredOutputInner (exchange, skipKeys, newOutput, storedOutput, strictTypeCheck);
                    }
                    return true;
                }
                assertNewAndStoredOutput (exchange: any, skipKeys: any, newOutput: any, storedOutput: any, strictTypeCheck = true, assertingKey: Str = undefined) {
                    return this.assertNewAndStoredOutputInner (exchange, skipKeys, newOutput, storedOutput, strictTypeCheck, assertingKey);
                }
                async runStaticRequestTests (targetExchange: Str = undefined, testName: Str = undefined) {
                    await this.runStaticTests ('request', targetExchange, testName);
                }
                async runStaticTests (type: any, targetExchange: Str = undefined, testName: Str = undefined) {
                    this.loadStaticData ('dir', targetExchange);
                    this.getNumberOfTestsFromExchange (undefined, undefined, testName);
                    this.assertNewAndStoredOutput (undefined, undefined, undefined, undefined);
                    this.assertNewAndStoredOutput (undefined, undefined, undefined, undefined, false);
                }
            }
        `);
        expect(mainOut).toContain('Init(exchangeId *string, symbolArgv *string, methodArgv *string)');
        expect(mainOut).toContain('TestExchange(exchange any, providedSymbol *string)');
        expect(mainOut).toContain('AssertStaticError(cond any, message any, calculatedOutput any, storedOutput any, key *string)');
        expect(mainOut).toContain('LoadStaticData(folder any, targetExchange *string)');
        expect(mainOut).toContain('GetNumberOfTestsFromExchange(exchange any, exchangeData any, testName *string)');
        expect(mainOut).toContain('AssertNewAndStoredOutputInner(exchange any, skipKeys any, newOutput any, storedOutput any, strictTypeCheck bool, assertingKey *string)');
        expect(mainOut).toContain('AssertNewAndStoredOutput(exchange any, skipKeys any, newOutput any, storedOutput any, strictTypeCheck bool, assertingKey *string)');
        expect(mainOut).toContain('RunStaticRequestTests(targetExchange *string, testName *string)');
        expect(mainOut).toContain('RunStaticTests(typeVar any, targetExchange *string, testName *string)');
        expect(mainOut).toContain('this.AssertStaticError(false, "m", newOutput, storedOutput, nil)');
        expect(mainOut).toContain('this.AssertNewAndStoredOutputInner(exchange, skipKeys, newOutput, storedOutput, strictTypeCheck, &key)');
        expect(mainOut).toContain('this.AssertNewAndStoredOutputInner(exchange, skipKeys, newOutput, storedOutput, strictTypeCheck, nil)');
        expect(mainOut).toContain('this.AssertNewAndStoredOutput(nil, nil, nil, nil, true, nil)');
        expect(mainOut).toContain('this.AssertNewAndStoredOutput(nil, nil, nil, nil, false, nil)');
        expect(mainOut).toContain('InitExchange(*exchangeId, map[string]any{}, false)');
        expect(mainOut).not.toContain('GetArgStringPtr(');
    });

    test('GetArgStringPtr: checkedSymbol *string branches cleanly for assertNonEmtpyArray and testTicker', () => {
        const out = transpileFile('ts/src/test/Exchange/test.fetchTickers.ts', `
            type Str = string | undefined;
            type Strings = string[] | undefined;
            import { testSharedMethods, testTicker } from './helpers';
            async function testFetchTickers (exchange: any, skippedProperties: any, symbol: string) {
                await fetchTickersHelperTest (exchange, skippedProperties, undefined);
                await fetchTickersHelperTest (exchange, skippedProperties, [ symbol ]);
            }
            async function fetchTickersHelperTest (exchange: any, skippedProperties: any, argSymbols: Strings, argParams = {}) {
                let checkedSymbol: Str = undefined;
                if (argSymbols !== undefined && argSymbols.length === 1) {
                    checkedSymbol = argSymbols[0];
                }
                testSharedMethods.assertNonEmtpyArray (exchange, skippedProperties, 'fetchTickers', [], checkedSymbol);
                testTicker (exchange, skippedProperties, 'fetchTickers', {}, checkedSymbol);
            }
        `);
        // H141-G07 also concretely types skippedProperties as map[string]any
        expect(out).toContain('FetchTickersHelperTest(exchange any, skippedProperties map[string]any, argSymbols []string, argParams map[string]any)');
        expect(out).toContain('[]string{symbol}');
        expect(out).toContain('var checkedSymbol *string = nil');
        expect(out).toContain('if checkedSymbol != nil {');
        expect(out).toContain('testSharedMethods.AssertNonEmtpyArray(exchange, skippedProperties, "fetchTickers", []any{}, *checkedSymbol)');
        expect(out).toContain('testSharedMethods.AssertNonEmtpyArray(exchange, skippedProperties, "fetchTickers", []any{})');
        expect(out).toContain('TestTicker(exchange, skippedProperties, "fetchTickers", map[string]any{}, *checkedSymbol)');
        expect(out).toContain('TestTicker(exchange, skippedProperties, "fetchTickers", map[string]any{}, nil)');
    });
});
