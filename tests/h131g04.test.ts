import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('H131-G04 Go MarketTyped elimination', () => {
    const TYPES = 'export type Dict = { [key: string]: any };\n'
        + 'export type List = any[];\n'
        + 'export type Str = string | undefined;\n'
        + 'export type Int = number | undefined;\n'
        + 'export type Num = number | undefined;\n'
        + 'export type Market = Dict | undefined;\n'
        + 'export interface MarketInterface { [key: string]: any; }\n';

    const printFile = (relPath: string, body: string, extraGoConfig: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h131g04-'));
        try {
            const baseDir = path.join (tmp, 'ts', 'src', 'base');
            fs.mkdirSync (baseDir, { 'recursive': true });
            fs.writeFileSync (path.join (baseDir, 'types.ts'), TYPES);
            const targetPath = path.join (tmp, relPath);
            fs.mkdirSync (path.dirname (targetPath), { 'recursive': true });
            fs.writeFileSync (targetPath, body);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, ...extraGoConfig } } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (targetPath).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };

    test ('setMarkets extracts value via comma-ok map assertion without MarketTyped', () => {
        const out = printFile (
            'ts/src/base/Exchange.ts',
            'import { Dict } from \'./types\';\n'
            + 'export class Exchange {\n'
            + '    toArray (x: any): any[] { return x; }\n'
            + '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o[k]; }\n'
            + '    setMarkets (markets: any) {\n'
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
            + '}\n'
        );
        expect (out).toContain ('var value, _ = marketValues[i].(map[string]any)');
        expect (out).not.toContain ('MarketTyped');
    });

    test ('safeMarket types market param via GetArgMap, extracts list rows natively, and derefs pointer writes', () => {
        const out = printFile (
            'ts/src/base/Exchange.ts',
            'import { Dict, Str, Market, MarketInterface } from \'./types\';\n'
            + 'export class Exchange {\n'
            + '    markets_by_id: Dict = {};\n'
            + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return o[k]; }\n'
            + '    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
            + '    safeBool (o: any, k: any, d: any = undefined): any { return d; }\n'
            + '    safeCurrencyCode (c: Str): Str { return c; }\n'
            + '    safeMarketStructure (m: Dict = {}): Dict { return m; }\n'
            + '    safeMarket (marketId: Str = undefined, market: Market = undefined, delimiter: Str = undefined, marketType: Str = undefined): MarketInterface {\n'
            + '        if (marketId !== undefined) {\n'
            + '            if ((this.markets_by_id !== undefined) && (marketId in this.markets_by_id)) {\n'
            + '                const markets = this.safeList (this.markets_by_id, marketId, []);\n'
            + '                const numMarkets = markets.length;\n'
            + '                if (numMarkets === 1) {\n'
            + '                    return markets[0];\n'
            + '                }\n'
            + '                for (let i = 0; i < markets.length; i++) {\n'
            + '                    const currentMarket = markets[i];\n'
            + '                    if (this.safeBool (currentMarket, marketType, false)) {\n'
            + '                        return currentMarket;\n'
            + '                    }\n'
            + '                }\n'
            + '            } else if (delimiter !== undefined && delimiter !== \'\') {\n'
            + '                const parts = marketId.split (delimiter);\n'
            + '                const result = this.safeMarketStructure ({ \'symbol\': marketId, \'marketId\': marketId });\n'
            + '                const baseId = this.safeString (parts, 0);\n'
            + '                const base = this.safeCurrencyCode (baseId);\n'
            + '                result[\'baseId\'] = baseId;\n'
            + '                if (base !== undefined) {\n'
            + '                    result[\'base\'] = base;\n'
            + '                }\n'
            + '                return result;\n'
            + '            }\n'
            + '        }\n'
            + '        if (market !== undefined) {\n'
            + '            return market;\n'
            + '        }\n'
            + '        return this.safeMarketStructure ({ \'symbol\': marketId });\n'
            + '    }\n'
            + '}\n'
        );
        expect (out).toContain ('var market map[string]any = GetArgMap(optionalArgs, 1, nil)');
        expect (out).toContain ('var firstMarket, _ = markets[0].(map[string]any)');
        expect (out).toContain ('var currentMarket, _ = markets[i].(map[string]any)');
        expect (out).toContain ('if baseId != nil {');
        expect (out).toContain ('result["baseId"] = *baseId');
        expect (out).toContain ('result["base"] = *base');
        expect (out).not.toContain ('MarketTyped');
    });

    test ('market method extracts map/list rows via comma-ok map assertion and handles guarded index return', () => {
        const out = printFile (
            'ts/src/base/Exchange.ts',
            'import { Dict, Str, MarketInterface } from \'./types\';\n'
            + 'export class Exchange {\n'
            + '    markets: { [key: string]: MarketInterface } = {};\n'
            + '    markets_by_id: { [key: string]: MarketInterface[] } = {};\n'
            + '    safeBool (o: any, k: any, d: any = undefined): any { return d; }\n'
            + '    market (symbol: Str): MarketInterface {\n'
            + '        if (symbol === undefined) {\n'
            + '            throw new Error (\'missing\');\n'
            + '        }\n'
            + '        const markets = this.markets;\n'
            + '        const marketsById = this.markets_by_id;\n'
            + '        if (symbol in markets) {\n'
            + '            return markets[symbol];\n'
            + '        } else if ((marketsById !== undefined) && (symbol in marketsById)) {\n'
            + '            const marketsList = marketsById[symbol];\n'
            + '            for (let i = 0; i < marketsList.length; i++) {\n'
            + '                const market = marketsList[i];\n'
            + '                if (this.safeBool (market, \'spot\', false)) {\n'
            + '                    return market;\n'
            + '                }\n'
            + '            }\n'
            + '            return marketsList[0];\n'
            + '        }\n'
            + '        throw new Error (\'bad\');\n'
            + '    }\n'
            + '}\n',
            { 'unifiedNullableStringParams': { 'market': [ 0 ] } }
        );
        expect (out).toContain ('var foundMarket, _ = markets[*symbol].(map[string]any)');
        expect (out).toContain ('var market, _ = marketsList[i].(map[string]any)');
        expect (out).toContain ('var firstMarket, _ = marketsList[0].(map[string]any)');
        expect (out).toContain ('return firstMarket');
        expect (out).not.toContain ('MarketTyped');
    });

    test ('createExpiredOptionMarket derefs pointer properties natively and keeps plain string properties direct', () => {
        const out = printFile (
            'ts/src/binance.ts',
            'import { Str, Int, Num, MarketInterface } from \'./base/types\';\n'
            + 'export class Binance {\n'
            + '    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
            + '    safeInteger (o: any, k: any): Int { return undefined; }\n'
            + '    parseNumber (v: any): Num { return undefined; }\n'
            + '    parse8601 (s: Str): Int { return undefined; }\n'
            + '    convertExpireDate (s: Str): Str { return s; }\n'
            + '    createExpiredOptionMarket (symbol: string): MarketInterface {\n'
            + '        const parts = symbol.split (\'-\');\n'
            + '        let base = this.safeString (parts, 0, \'\');\n'
            + '        const strike = this.safeInteger (parts, 2);\n'
            + '        const quote = \'USDT\';\n'
            + '        const datetime = (base === \'\') ? undefined : this.convertExpireDate (base);\n'
            + '        return {\n'
            + '            \'id\': symbol,\n'
            + '            \'quote\': quote,\n'
            + '            \'base\': base,\n'
            + '            \'strike\': strike,\n'
            + '            \'expiry\': this.parse8601 (datetime),\n'
            + '            \'expiryDatetime\': datetime,\n'
            + '            \'contractSize\': this.parseNumber (\'1\'),\n'
            + '        } as MarketInterface;\n'
            + '    }\n'
            + '}\n'
        );
        expect (out).toContain ('var expiredMarket map[string]any = map[string]any{');
        expect (out).toMatch (/"quote":\s+quote,/);
        expect (out).toContain ('if base != nil {');
        expect (out).toContain ('expiredMarket["base"] = *base');
        expect (out).toContain ('if strike != nil {');
        expect (out).toContain ('expiredMarket["strike"] = *strike');
        expect (out).toContain ('if ptrVal := this.Parse8601(datetime); ptrVal != nil {');
        expect (out).toContain ('expiredMarket["expiry"] = *ptrVal');
        expect (out).toContain ('expiredMarket["expiryDatetime"] = *datetime');
        expect (out).toContain ('return expiredMarket');
        expect (out).not.toContain ('expiredMarket["quote"] = *quote');
    });

    test ('plain createExpiredOptionMarket with no pointer fields stays direct return (negative)', () => {
        const out = printFile (
            'ts/src/plain.ts',
            'import { MarketInterface } from \'./base/types\';\n'
            + 'export class Plain {\n'
            + '    createExpiredOptionMarket (symbol: string): MarketInterface {\n'
            + '        return { \'id\': symbol, \'spot\': false } as MarketInterface;\n'
            + '    }\n'
            + '}\n'
        );
        expect (out).not.toContain ('var expiredMarket');
        expect (out).toContain ('return map[string]any{');
    });

    test ('fetchMarkets pushing market literal before this.setMarkets derefs pointer fields; non-setMarkets push stays untouched', () => {
        const out = printFile (
            'ts/src/coinsph.ts',
            'import { Dict, Str } from \'./base/types\';\n'
            + 'export class Coinsph {\n'
            + '    safeString (o: any, k: any): Str { return undefined; }\n'
            + '    setMarkets (m: any) { return m; }\n'
            + '    async fetchMarkets (): Promise<any[]> {\n'
            + '        const result = [];\n'
            + '        const id = this.safeString ({}, \'symbol\');\n'
            + '        result.push ({ \'id\': id, \'spot\': true });\n'
            + '        this.setMarkets (result);\n'
            + '        return result;\n'
            + '    }\n'
            + '    async fetchOther (): Promise<any[]> {\n'
            + '        const other = [];\n'
            + '        const id = this.safeString ({}, \'symbol\');\n'
            + '        other.push ({ \'id\': id, \'spot\': true });\n'
            + '        return other;\n'
            + '    }\n'
            + '}\n'
        );
        expect (out).toContain ('var marketRow map[string]any = map[string]any{');
        expect (out).toContain ('marketRow["id"] = *id');
        expect (out).toContain ('result = append(result, marketRow)');
        expect (out).toContain ('other = append(other, map[string]any{');
    });

    test ('PredictionExchange.setMarkets derefs pointer write to copy[symbol]', () => {
        const out = printFile (
            'ts/src/base/PredictionExchange.ts',
            'import { Dict, Str } from \'./types\';\n'
            + 'export class PredictionExchange {\n'
            + '    extend (a: any, b: any): Dict { return a; }\n'
            + '    safeString2 (o: any, k1: string, k2: string): Str { return undefined; }\n'
            + '    setMarkets (markets: any) {\n'
            + '        const row: any = markets;\n'
            + '        const copy = this.extend ({}, row);\n'
            + '        copy[\'symbol\'] = this.safeString2 (row, \'market\', \'symbol\');\n'
            + '        return copy;\n'
            + '    }\n'
            + '}\n'
        );
        expect (out).toContain ('if ptrVal := this.SafeString2(row, "market", "symbol"); ptrVal != nil {');
        expect (out).toContain ('copy["symbol"] = *ptrVal');
        expect (out).toContain ('copy["symbol"] = nil');
    });
});
