import * as fs from 'fs';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

const PLAIN_PARSER = {
    'NUM_LINES_END_FILE': 0,
    'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(',
    'ELEMENT_ACCESS_WRAPPER_CLOSE': ')',
};

describe('csharp Promise.all native Task.WhenAll extensions', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h140c04-promiseall');
    const BASE = path.join(TMP, 'ts', 'src', 'base', 'Exchange.ts');
    const ABSTRACT = path.join(TMP, 'ts', 'src', 'abstract', 'ex.ts');
    const VENUE = path.join(TMP, 'ts', 'src', 'ex.ts');
    let plainOut: string;
    let resolvedOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(BASE), { recursive: true });
        fs.mkdirSync(path.dirname(ABSTRACT), { recursive: true });
        fs.writeFileSync(BASE,
            'export type Dict = { [key: string]: any };\n' +
            'export type List = any[];\n' +
            'export type NullableList = List | undefined;\n' +
            'export class Base {\n' +
            '    request(path: any, api: any, method: any, params: any, config: any): Promise<any> { return undefined as any; }\n' +
            '    extend(...args: any[]): any { return {}; }\n' +
            '    safeDict(obj: any, key: any, def?: any): any { return {}; }\n' +
            '    async signIn(): Promise<any> { return {}; }\n' +
            '    async fetchCurrencies(): Promise<any> { return {}; }\n' +
            '    async loadTimeDifference(): Promise<any> { return 0; }\n' +
            '}\n');
        fs.writeFileSync(ABSTRACT,
            'import { Base, Dict, List } from "../base/Exchange.js";\n' +
            'export abstract class ExBase extends Base {\n' +
            '    publicGetDict (params = {}): Promise<Dict> { return this.request ("d", "public", "GET", params, {}); }\n' +
            '    publicGetList (params = {}): Promise<List> { return this.request ("l", "public", "GET", params, {}); }\n' +
            '}\n');
        fs.writeFileSync(VENUE,
            'import { ExBase } from "./abstract/ex.js";\n' +
            'import { List, NullableList } from "./base/Exchange.js";\n' +
            'export class Ex extends ExBase {\n' +
            '    async fetchSpotMarkets (params = {}): Promise<any[]> { return []; }\n' +
            '    async fetchSwapMarkets (params = {}): Promise<any[]> { return []; }\n' +
            '    async fetchTickerV1 (symbol: string): Promise<any> { return {}; }\n' +
            '    async fetchTickerV2 (symbol: string): Promise<any> { return {}; }\n' +
            '    async fetchOpenOrders (symbol: string): Promise<any[]> { return []; }\n' +
            '    async fetchClosedOrders (symbol: string): Promise<any[]> { return []; }\n' +
            '    async marketsEndpointCall (req: any): Promise<any> { return {}; }\n' +
            '    async testOne (): Promise<any> { return true; }\n' +
            '    async testTwo (): Promise<any> { return true; }\n' +
            '    async testVoid (): Promise<void> { return; }\n' +
            '    async loadMigrationStatus (): Promise<boolean> { return true; }\n' +
            '    // 1. mixed Dict + List task locals (independentreserve shape)\n' +
            '    async mixedLocals (params = {}): Promise<any> {\n' +
            '        const p1 = this.publicGetList (params);\n' +
            '        const p2 = this.publicGetDict (params);\n' +
            '        const responses = await Promise.all ([ p1, p2 ]);\n' +
            '        return responses;\n' +
            '    }\n' +
            '    // 2. fixed straight-line local promise list (bigone / bit2me / polymarket shape)\n' +
            '    async fixedLocalList (params = {}): Promise<any> {\n' +
            '        const promises = [ this.publicGetDict (params), this.publicGetList (params) ];\n' +
            '        const responses = await Promise.all (promises);\n' +
            '        return responses;\n' +
            '    }\n' +
            '    // 3. fixed straight-line local list with unconditional push (aster shape)\n' +
            '    async fixedWithPush (params = {}): Promise<any> {\n' +
            '        const promises = [ this.publicGetDict (params), this.publicGetDict (params) ];\n' +
            '        promises.push (this.signIn ());\n' +
            '        const results = await Promise.all (promises);\n' +
            '        return results;\n' +
            '    }\n' +
            '    // 4. reassigned let list + try/catch assignment (coinbase shape)\n' +
            '    async reassignedTryCatch (params = {}): Promise<any> {\n' +
            '        let unresolved: List = [];\n' +
            '        try {\n' +
            '            unresolved = [ this.publicGetDict (params) ];\n' +
            '        } catch (e) {\n' +
            '            unresolved = [];\n' +
            '        }\n' +
            '        let resolved: NullableList = undefined;\n' +
            '        try {\n' +
            '            resolved = await Promise.all (unresolved);\n' +
            '        } catch (e) {\n' +
            '            resolved = [];\n' +
            '        }\n' +
            '        return resolved;\n' +
            '    }\n' +
            '    // 5. slot-0-only with conditional side effect (grvt shape)\n' +
            '    async slot0Literal (flag: boolean, params = {}): Promise<any> {\n' +
            '        const m = this.publicGetDict (params);\n' +
            '        const promises = [ m ];\n' +
            '        if (flag) {\n' +
            '            promises.push (this.signIn ());\n' +
            '        }\n' +
            '        const results = await Promise.all (promises);\n' +
            '        const resp = this.safeDict (results, 0);\n' +
            '        return resp;\n' +
            '    }\n' +
            '    // 6. slot-0-only with initial push + conditional side effect (kraken shape)\n' +
            '    async slot0Push (flag: boolean, params = {}): Promise<any> {\n' +
            '        const promises = [];\n' +
            '        promises.push (this.publicGetDict (params));\n' +
            '        if (flag) {\n' +
            '            promises.push (this.loadTimeDifference ());\n' +
            '        }\n' +
            '        const responses = await Promise.all (promises);\n' +
            '        const resp = this.safeDict (responses, 0);\n' +
            '        return resp;\n' +
            '    }\n' +
            '    // 7. resolver-backed Task<object> pushed in loop (ibkr / TestMethods shape)\n' +
            '    async resolverLoop (xs: any[]): Promise<any> {\n' +
            '        const promises = [];\n' +
            '        for (let i = 0; i < xs.length; i++) {\n' +
            '            promises.push (this.marketsEndpointCall (xs[i]));\n' +
            '        }\n' +
            '        const responses = await Promise.all (promises);\n' +
            '        return responses;\n' +
            '    }\n' +
            '    // 8. resolver-backed discarded local list (TestMethods.runBrokerIdTests shape)\n' +
            '    async discardedLocal (): Promise<void> {\n' +
            '        const promises = [ this.testOne (), this.testTwo () ];\n' +
            '        await Promise.all (promises);\n' +
            '    }\n' +
            '    // 8b. resolver-backed discarded mixed Task + Task<object> list\n' +
            '    async discardedMixedVoid (): Promise<void> {\n' +
            '        const promises = [ this.testOne (), this.testVoid () ];\n' +
            '        await Promise.all (promises);\n' +
            '    }\n' +
            '    // 9. resolver-backed MarketInterface list + native indexing (Group D FetchMarkets shape)\n' +
            '    async marketList (params = {}): Promise<any> {\n' +
            '        const promises = [ this.fetchSpotMarkets (params), this.fetchSwapMarkets (params) ];\n' +
            '        const resolved = await Promise.all (promises);\n' +
            '        return resolved[0];\n' +
            '    }\n' +
            '    // 10. resolver-backed MarketInterface destructured slots (derive/mexc shape)\n' +
            '    async marketSlots (params = {}): Promise<any> {\n' +
            '        const a = this.fetchSpotMarkets (params);\n' +
            '        const b = this.fetchSwapMarkets (params);\n' +
            '        const [ spot, swap ] = await Promise.all ([ a, b ]);\n' +
            '        return [ spot, swap ];\n' +
            '    }\n' +
            '    // 10b. resolver-backed Ticker destructured slots (gemini shape)\n' +
            '    async tickerSlots (symbol: string): Promise<any> {\n' +
            '        const a = this.fetchTickerV1 (symbol);\n' +
            '        const b = this.fetchTickerV2 (symbol);\n' +
            '        const [ ta, tb ] = await Promise.all ([ a, b ]);\n' +
            '        return [ ta, tb ];\n' +
            '    }\n' +
            '    // 10c. resolver-backed Order list destructured slots (whitebit shape)\n' +
            '    async orderSlots (symbol: string): Promise<any> {\n' +
            '        const [ open, closed ] = await Promise.all ([ this.fetchOpenOrders (symbol), this.fetchClosedOrders (symbol) ]);\n' +
            '        return [ open, closed ];\n' +
            '    }\n' +
            '    // 10d. negative: non-destructured Ticker list keeps helper\n' +
            '    async negTickerList (symbol: string): Promise<any> {\n' +
            '        const rs = await Promise.all ([ this.fetchTickerV1 (symbol), this.fetchTickerV2 (symbol) ]);\n' +
            '        return rs;\n' +
            '    }\n' +
            '    // 10e. conditional heterogeneous pushes without else (interactivebrokers / kucoin shape)\n' +
            '    async conditionalHetero (a: boolean, b: boolean, params = {}): Promise<any> {\n' +
            '        const promises = [];\n' +
            '        promises.push (this.publicGetDict (params));\n' +
            '        if (a) {\n' +
            '            promises.push (this.publicGetList (params));\n' +
            '        }\n' +
            '        if (b) {\n' +
            '            promises.push (this.fetchSpotMarkets (params));\n' +
            '            promises.push (this.loadMigrationStatus ());\n' +
            '        }\n' +
            '        const results = await Promise.all (promises);\n' +
            '        return results;\n' +
            '    }\n' +
            '    // 11. negative: slot0 reads index 1 -> keeps helper\n' +
            '    async negSlot1Read (flag: boolean, params = {}): Promise<any> {\n' +
            '        const m = this.publicGetDict (params);\n' +
            '        const promises = [ m ];\n' +
            '        if (flag) {\n' +
            '            promises.push (this.signIn ());\n' +
            '        }\n' +
            '        const results = await Promise.all (promises);\n' +
            '        const resp = this.safeDict (results, 1);\n' +
            '        return resp;\n' +
            '    }\n' +
            '    // 12. negative: dynamic mixed Dict + List push -> keeps helper\n' +
            '    async negDynamicMixed (flag: boolean, params = {}): Promise<any> {\n' +
            '        const promises = [];\n' +
            '        if (flag) {\n' +
            '            promises.push (this.publicGetDict (params));\n' +
            '        } else {\n' +
            '            promises.push (this.publicGetList (params));\n' +
            '        }\n' +
            '        const results = await Promise.all (promises);\n' +
            '        return results;\n' +
            '    }\n' +
            '    // 13. negative: non-array-literal write to target -> keeps helper\n' +
            '    async negBadTarget (params = {}): Promise<any> {\n' +
            '        let unresolved: List = [];\n' +
            '        unresolved = [ this.publicGetDict (params) ];\n' +
            '        let resolved: any = undefined;\n' +
            '        resolved = await Promise.all (unresolved);\n' +
            '        resolved = {};\n' +
            '        return resolved;\n' +
            '    }\n' +
            '}\n');
        const plain = new Transpiler({ 'verbose': false, 'csharp': { 'parser': PLAIN_PARSER } });
        plainOut = plain.transpileCSharpByPath(VENUE).content;
        const resolved = new Transpiler({ 'verbose': false, 'csharp': { 'parser': PLAIN_PARSER } });
        (resolved as any).csharpTranspiler.csharpPromiseAllTaskTypeResolver = (call: any) => {
            const name = call?.expression?.name?.text;
            if ((name === 'signIn') || (name === 'loadTimeDifference') || (name === 'marketsEndpointCall') || (name === 'testOne') || (name === 'testTwo')) { return 'object'; }
            if (name === 'testVoid') { return '__TASK__'; }
            if (name === 'loadMigrationStatus') { return 'bool'; }
            if (name === 'fetchCurrencies') { return 'IDictionary<string, object>'; }
            if ((name === 'fetchSpotMarkets') || (name === 'fetchSwapMarkets')) { return 'List<ccxt.MarketInterface>'; }
            if ((name === 'fetchTickerV1') || (name === 'fetchTickerV2')) { return 'ccxt.Ticker'; }
            if ((name === 'fetchOpenOrders') || (name === 'fetchClosedOrders')) { return 'List<ccxt.Order>'; }
            return undefined;
        };
        resolvedOut = resolved.transpileCSharpByPath(VENUE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    const method = (source: string, name: string): string => {
        const start = source.indexOf(' ' + name + '(');
        expect(start).toBeGreaterThan(-1);
        const next = source.indexOf('\n    public ', start + 1);
        return source.substring(start, next < 0 ? source.length : next);
    };

    test('mixed Dict + List implicit-API locals go native without promiseAll', () => {
        const body = method(plainOut, 'mixedLocals');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('var p1 = this.publicGetList(parameters);');
        expect(body).toContain('var p2 = this.publicGetDict(parameters);');
        expect(body).toContain('await Task.WhenAll(p1, p2);');
        expect(body).toContain('List<object> responses = new List<object> { p1.Result, p2.Result };');
    });

    test('fixed straight-line local promise list goes native', () => {
        const body = method(plainOut, 'fixedLocalList');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('await Task.WhenAll(');
        expect(body).toContain('List<object> responses = new List<object> { ');
    });

    test('fixed straight-line local list with unconditional push goes native with resolver', () => {
        const body = method(resolvedOut, 'fixedWithPush');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('await Task.WhenAll(');
        expect(body).toContain('this.signIn()');
    });

    test('reassigned let promise list + try/catch assignment goes native', () => {
        const body = method(plainOut, 'reassignedTryCatch');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<Task<Dictionary<string, object>>> unresolved = new List<Task<Dictionary<string, object>>>() {};');
        expect(body).toContain('unresolved = new List<Task<Dictionary<string, object>>> {this.publicGetDict(parameters)};');
        expect(body).toContain('resolved = new List<object>(await Task.WhenAll(unresolved));');
    });

    test('slot-0-only literal with conditional push uses List<Task> + Task.WhenAll', () => {
        const body = method(resolvedOut, 'slot0Literal');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('var m = this.publicGetDict(parameters);');
        expect(body).toContain('List<Task> promises = new List<Task>() {m};');
        expect(body).toContain('promises.Add(this.signIn());');
        expect(body).toContain('await Task.WhenAll(promises);');
        expect(body).toContain('List<object> results = new List<object> { m.Result };');
    });

    test('slot-0-only initial push with conditional push uses List<Task> + Task.WhenAll', () => {
        const body = method(resolvedOut, 'slot0Push');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<Task> promises = new List<Task>() {};');
        expect(body).toMatch(/var hxauTask\d+_0 = this\.publicGetDict\(parameters\);/);
        expect(body).toMatch(/promises\.Add\(hxauTask\d+_0\);/);
        expect(body).toContain('await Task.WhenAll(promises);');
        expect(body).toMatch(/List<object> responses = new List<object> \{ hxauTask\d+_0\.Result \};/);
    });

    test('resolver-backed Task<object> loop goes native without promiseAll', () => {
        const body = method(resolvedOut, 'resolverLoop');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<Task<object>> promises = new List<Task<object>>() {};');
        expect(body).toContain('List<object> responses = new List<object>(await Task.WhenAll(promises));');
    });

    test('resolver-backed discarded local list emits bare await Task.WhenAll', () => {
        const body = method(resolvedOut, 'discardedLocal');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<Task<object>> promises = new List<Task<object>> {this.testOne(), this.testTwo()};');
        expect(body).toContain('await Task.WhenAll(promises);');
        expect(body).not.toContain('new List<object>(await Task.WhenAll');
    });

    test('resolver-backed discarded mixed Task + Task<object> list uses List<Task>', () => {
        const body = method(resolvedOut, 'discardedMixedVoid');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<Task> promises = new List<Task> {this.testOne(), this.testVoid()};');
        expect(body).toContain('await Task.WhenAll(promises);');
    });

    test('resolver-backed MarketInterface list types awaited result and indexes natively', () => {
        const body = method(resolvedOut, 'marketList');
        expect(body).not.toContain('promiseAll(');
        expect(body).not.toContain('getValue(');
        expect(body).toContain('List<Task<List<ccxt.MarketInterface>>> promises = new List<Task<List<ccxt.MarketInterface>>> {this.fetchSpotMarkets(parameters), this.fetchSwapMarkets(parameters)};');
        expect(body).toContain('List<List<ccxt.MarketInterface>> resolved = new List<List<ccxt.MarketInterface>>(await Task.WhenAll(promises));');
        expect(body).toContain('(resolved != null && 0 < resolved.Count ? resolved[0] : null)');
    });

    test('resolver-backed MarketInterface destructuring types holder array without IList<object> casts', () => {
        const body = method(resolvedOut, 'marketSlots');
        expect(body).not.toContain('promiseAll(');
        expect(body).not.toContain('((IList<object>)');
        expect(body).toContain('List<ccxt.MarketInterface>[] spotswapVariable = await Task.WhenAll(new List<Task<List<ccxt.MarketInterface>>>() {a, b});');
        expect(body).toContain('var spot = spotswapVariable[0];');
    });

    test('resolver-backed Ticker destructuring detypes slots with FromTicker', () => {
        const body = method(resolvedOut, 'tickerSlots');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('ccxt.Ticker[] tatbVariable = await Task.WhenAll(new List<Task<ccxt.Ticker>>() {a, b});');
        expect(body).toContain('var ta = ccxt.BaseExchange.FromTicker(tatbVariable[0]);');
        expect(body).toContain('var tb = ccxt.BaseExchange.FromTicker(tatbVariable[1]);');
    });

    test('resolver-backed Order list destructuring detypes slots with FromOrderList', () => {
        const body = method(resolvedOut, 'orderSlots');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<ccxt.Order>[] openclosedVariable = await Task.WhenAll(new List<Task<List<ccxt.Order>>> {this.fetchOpenOrders(symbol), this.fetchClosedOrders(symbol)});');
        expect(body).toContain('var open = ccxt.BaseExchange.FromOrderList(openclosedVariable[0]);');
        expect(body).toContain('var closed = ccxt.BaseExchange.FromOrderList(openclosedVariable[1]);');
    });

    test('conditional heterogeneous pushes emit typed task locals + Task.WhenAll without promiseAll', () => {
        const body = method(resolvedOut, 'conditionalHetero');
        expect(body).not.toContain('promiseAll(');
        expect(body).toContain('List<Task> promises = new List<Task>() {};');
        expect(body).toMatch(/Task<List<object>> hxauTask\d+_1 = null;/);
        expect(body).toMatch(/Task<List<ccxt\.MarketInterface>> hxauTask\d+_2 = null;/);
        expect(body).toMatch(/Task<bool> hxauTask\d+_3 = null;/);
        expect(body).toMatch(/var hxauTask\d+_0 = this\.publicGetDict\(parameters\);/);
        expect(body).toContain('await Task.WhenAll(promises);');
        expect(body).toMatch(/results\.Add\(hxauTask\d+_0\.Result\);/);
        expect(body).toMatch(/if \(hxauTask\d+_1 != null\) \{ results\.Add\(hxauTask\d+_1\.Result\); \}/);
        expect(body).toMatch(/if \(hxauTask\d+_2 != null\) \{ results\.Add\(ccxt\.BaseExchange\.FromMarketInterfaceList\(hxauTask\d+_2\.Result\)\); \}/);
        expect(body).toMatch(/if \(hxauTask\d+_3 != null\) \{ results\.Add\(hxauTask\d+_3\.Result\); \}/);
    });

    test.each([ 'negSlot1Read', 'negDynamicMixed', 'negBadTarget', 'negTickerList' ])('negative %s keeps promiseAll helper', (name) => {
        const body = method(resolvedOut, name);
        expect(body).toContain('promiseAll(');
        expect(body).not.toContain('Task.WhenAll');
    });
});
