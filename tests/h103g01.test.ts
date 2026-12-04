import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('go base native helpers (checkConflictingProxies, setMarkets, parseOHLCVs, *ToPrecision, cursor pagination)', () => {
    const TYPES = 'export type Dict = { [key: string]: any };\nexport type List = any[];\nexport type NullableList = List | undefined;\nexport type Str = string | undefined;\nexport type OHLCV = [ number, number, number, number, number, number ];\nexport type Market = Dict | undefined;\n';
    const printBase = (methods: string, extraGoConfig: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h103g01-'));
        try {
            const src = path.join (tmp, 'ts', 'src', 'base');
            fs.mkdirSync (src, { 'recursive': true });
            fs.writeFileSync (path.join (src, 'types.ts'), TYPES);
            const code = 'import { Dict, List, NullableList, Str, OHLCV, Market } from \'./types\';\n'
                + 'export class Exchange {\n'
                + '    toArray (x: any): any[] {\n        return x;\n    }\n'
                + '    arrayConcat (a: any[], b: any[]): any[] {\n        return a;\n    }\n'
                + '    safeDict (o: any, k: any, d: Dict = undefined): Dict {\n        return o[k];\n    }\n'
                + '    safeList (o: any, k: any, d: List = undefined): List {\n        return o[k];\n    }\n'
                + '    parseOHLCV (o: any, m: Market = undefined): OHLCV {\n        return o;\n    }\n'
                + '    decimalToPrecision (x: any, r: number, p: any): string {\n        return \'\';\n    }\n'
                + '    async fetchAccounts (p: Dict = {}): Promise<List> {\n        return [];\n    }\n'
                + '    keep (x: any): any {\n        return x;\n    }\n'
                + methods
                + '}\n';
            fs.writeFileSync (path.join (src, 'Exchange.ts'), code);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, ...extraGoConfig } } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'Exchange.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };

    test ('checkConflictingProxies types both Str params as *string with native nil compares', () => {
        const out = printBase (
            '    checkConflictingProxies (proxyAgentSet: Str, proxyUrlSet: Str) {\n'
            + '        const a = (proxyAgentSet !== undefined) && (proxyAgentSet !== \'\');\n'
            + '        const b = (proxyUrlSet !== undefined) && (proxyUrlSet !== \'\');\n'
            + '        return a && b;\n'
            + '    }\n'
        );
        expect (out).toContain ('CheckConflictingProxies(proxyAgentSet *string, proxyUrlSet *string)');
        expect (out).not.toContain ('IsEqual(proxyUrlSet');
    });

    test ('setMarkets normalizes row through MarketTyped and reads keys/nil natively', () => {
        const out = printBase (
            '    setMarkets (markets: any) {\n'
            + '        const marketValues = this.toArray (markets);\n'
            + '        for (let i = 0; i < marketValues.length; i++) {\n'
            + '            const value = this.safeDict (marketValues, i, {});\n'
            + '            const valueDefined: Dict = {};\n'
            + '            const valueKeys = Object.keys (value);\n'
            + '            for (let j = 0; j < valueKeys.length; j++) {\n'
            + '                const valueKey = valueKeys[j];\n'
            + '                if (value[valueKey] !== undefined) {\n'
            + '                    valueDefined[valueKey] = value[valueKey];\n'
            + '                }\n'
            + '            }\n'
            + '        }\n'
            + '    }\n'
        );
        expect (out).toContain ('var value, _ = marketValues[i].(map[string]any)');
        expect (out).toContain ('value = map[string]any{}');
        expect (out).toContain ('value[valueKey] != nil');
        expect (out).toContain ('valueDefined[valueKey] = value[valueKey]');
        expect (out).not.toContain ('IsEqual(value[valueKey]');
        expect (out).not.toContain ('GetValue(value, valueKey)');
    });

    test ('setMarkets mutating row keeps original behavior (negative)', () => {
        const out = printBase (
            '    setMarkets (markets: any) {\n'
            + '        const marketValues = this.toArray (markets);\n'
            + '        for (let i = 0; i < marketValues.length; i++) {\n'
            + '            const value = this.safeDict (marketValues, i, {});\n'
            + '            value[\'x\'] = 1;\n'
            + '            const valueKeys = Object.keys (value);\n'
            + '            for (let j = 0; j < valueKeys.length; j++) {\n'
            + '                const valueKey = valueKeys[j];\n'
            + '                if (value[valueKey] !== undefined) {\n'
            + '                    this.keep (value[valueKey]);\n'
            + '                }\n'
            + '            }\n'
            + '        }\n'
            + '    }\n'
        );
        expect (out).not.toContain ('MarketTyped(marketValues[i])');
    });

    test ('parseOHLCVs with []any param reads ohlcvs[i] natively', () => {
        const out = printBase (
            '    parseOHLCVs (ohlcvs: NullableList, market: Market = undefined): OHLCV[] {\n'
            + '        if (ohlcvs === undefined) {\n            return [];\n        }\n'
            + '        const results: OHLCV[] = [];\n'
            + '        for (let i = 0; i < ohlcvs.length; i++) {\n'
            + '            results.push (this.parseOHLCV (ohlcvs[i], market));\n'
            + '        }\n'
            + '        return results;\n'
            + '    }\n',
            { 'unifiedSliceParams': { 'parseOHLCVs': { '0': '[]any' } } }
        );
        expect (out).toContain ('ParseOHLCVs(ohlcvs []any');
        expect (out).toContain ('len(ohlcvs)');
        expect (out).toContain ('this.ParseOHLCV(ohlcvs[i], market)');
        expect (out).not.toContain ('GetArrayLength(ohlcvs)');
        expect (out).not.toContain ('GetValue(ohlcvs, i)');
    });

    test ('convertTradingViewToOHLCV emits []any accumulator instead of [][]any', () => {
        const out = printBase (
            '    convertTradingViewToOHLCV (ohlcvs: Dict): OHLCV[] {\n'
            + '        const result: OHLCV[] = [];\n'
            + '        const ts = this.safeList (ohlcvs, \'t\', []);\n'
            + '        for (let i = 0; i < ts.length; i++) {\n'
            + '            result.push ([ ts[i], 0, 0, 0, 0, 0 ]);\n'
            + '        }\n'
            + '        return result;\n'
            + '    }\n'
        );
        expect (out).toContain ('var result []any = []any{}');
        expect (out).not.toContain ('var result [][]any');
    });

    test ('base *ToPrecision normalizes via ForceString and drops IsEqual', () => {
        const out = printBase (
            '    costToPrecision (symbol: Str, cost: any): Str {\n'
            + '        if (cost === undefined) {\n            return undefined;\n        }\n'
            + '        return this.decimalToPrecision (cost, 1, 2);\n'
            + '    }\n'
        );
        expect (out).toContain ('var costStr *string = this.ForceString(cost)');
        expect (out).toContain ('if costStr == nil {');
        expect (out).toContain ('this.DecimalToPrecision(*costStr, 1, 2)');
        expect (out).not.toContain ('IsEqual(cost, nil)');
    });

    test ('base *ToPrecision with extra param use keeps IsEqual (negative)', () => {
        const out = printBase (
            '    costToPrecision (symbol: Str, cost: any): Str {\n'
            + '        if (cost === undefined) {\n            return undefined;\n        }\n'
            + '        this.keep (cost);\n'
            + '        return this.decimalToPrecision (cost, 1, 2);\n'
            + '    }\n'
        );
        expect (out).not.toContain ('ForceString(cost)');
        expect (out).toContain ('IsEqual(cost, nil)');
    });

    test ('nil-declared NullableList receives awaited fetchAccounts and dynamic calls natively', () => {
        const out = printBase (
            '    async fetchPaginatedCallCursor (method: string, symbol: Str) {\n'
            + '        let result: any[] = [];\n'
            + '        let response: NullableList = undefined;\n'
            + '        if (method === \'fetchAccounts\') {\n'
            + '            response = await this.fetchAccounts ({});\n'
            + '        } else {\n'
            + '            response = await this[method] (symbol);\n'
            + '        }\n'
            + '        if (response === undefined) {\n            return result;\n        }\n'
            + '        const responseLength: number = response.length;\n'
            + '        result = this.arrayConcat (result, response);\n'
            + '        const last = this.safeDict (response, responseLength - 1);\n'
            + '        result.push (last);\n'
            + '        return result;\n'
            + '    }\n'
        );
        expect (out).toContain ('var response []any = nil');
        expect (out).toContain ('response = PanicOnError((<-this.FetchAccounts(map[string]any{})))');
        expect (out).toContain ('response, _ = PanicOnError((<-callDynamically(method, symbol))).([]any)');
        expect (out).toContain ('if response == nil {');
        expect (out).toContain ('var responseLength int = len(response)');
        expect (out).not.toContain ('IsEqual(response, nil)');
        expect (out).not.toContain ('GetArrayLength(response)');
    });

    test ('nil-declared untyped local keeps the box (negative)', () => {
        const out = printBase (
            '    async fetchPaginatedCallCursor (method: string, symbol: Str) {\n'
            + '        let result: any[] = [];\n'
            + '        let response: any = undefined;\n'
            + '        response = await this[method] (symbol);\n'
            + '        if (response === undefined) {\n            return result;\n        }\n'
            + '        const responseLength: number = response.length;\n'
            + '        return responseLength;\n'
            + '    }\n'
        );
        expect (out).toContain ('var response any = nil');
        expect (out).toContain ('GetArrayLength(response)');
    });

    test ('reassigned safeList from map fed to parseOHLCVs emits comma-ok []any', () => {
        const out = printBase (
            '    fetchKlines () {\n'
            + '        const response: Dict = {};\n'
            + '        let ohlcvs = this.safeList (response, \'data\', []);\n'
            + '        if (this.safeDict (response, \'data\') !== undefined) {\n'
            + '            ohlcvs = [ this.safeDict (response, \'data\') ];\n'
            + '        }\n'
            + '        return this.parseOHLCVs (ohlcvs);\n'
            + '    }\n'
            + '    parseOHLCVs (ohlcvs: NullableList): OHLCV[] {\n        return [];\n    }\n',
            { 'unifiedSliceParams': { 'parseOHLCVs': { '0': '[]any' } } }
        );
        expect (out).toContain ('var ohlcvs, _ = response["data"].([]any)');
        expect (out).toContain ('ohlcvs = []any{}');
        expect (out).not.toContain ('var ohlcvs any');
    });

    test ('checkRequiredArgument types argument *string, addresses string callers, and GetSymbolsForMarketType binds subType *string', () => {
        const out = printBase (
            '    getSymbolsForMarketType (marketType: Str = undefined, subType: Str = undefined): string[] {\n'
            + '        let filteredMarkets = this.markets;\n'
            + '        if (marketType !== undefined) {\n'
            + '            filteredMarkets = this.filterBy (filteredMarkets, \'type\', marketType);\n'
            + '        }\n'
            + '        if (subType !== undefined) {\n'
            + '            this.checkRequiredArgument (\'getSymbolsForMarketType\', subType, \'subType\', [ \'linear\' ]);\n'
            + '            filteredMarkets = this.filterBy (filteredMarkets, \'subType\', subType);\n'
            + '        }\n'
            + '        return [];\n'
            + '    }\n'
            + '    checkRequiredArgument (methodName: string, argument: any, argumentName: string, options: string[] = []) {\n'
            + '        const optionsLength = options.length;\n'
            + '        if ((argument === undefined) || ((optionsLength > 0) && (!(this.inArray (argument, options))))) {\n'
            + '            throw new ArgumentsRequired (methodName + argumentName);\n'
            + '        }\n'
            + '    }\n'
            + '    createOrder (side: string) {\n'
            + '        this.checkRequiredArgument (\'createOrder\', side, \'side\');\n'
            + '    }\n',
            { 'unifiedStringParams': { 'checkRequiredArgument': [ 0, 2 ], 'createOrder': [ 0 ] } }
        );
        expect (out).toContain ('CheckRequiredArgument(methodName string, argument *string, argumentName string');
        expect (out).toContain ('if (argument == nil)');
        expect (out).not.toContain ('IsEqual(argument');
        expect (out).toContain ('var marketType *string = GetArgStringPtr(optionalArgs, 0, nil)');
        expect (out).toContain ('var subType *string = GetArgStringPtr(optionalArgs, 1, nil)');
        expect (out).toContain ('this.CheckRequiredArgument("createOrder", &side, "side")');
    });
});
