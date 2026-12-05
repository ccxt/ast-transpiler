import { Transpiler, installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes, installCcxtGoIndexableTypes, installCcxtGoDictParams, installCcxtGoGb05ParamTypes } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('H105-G01 Go MapTyped & SafeDict2Typed native lowering', () => {
    const TYPES = [
        'export type Dict = { [key: string]: any };',
        'export type List = any[];',
        'export type Str = string | undefined;',
        'export type Bool = boolean | undefined;',
        'export type Market = Dict | undefined;',
        'export type MarketInterface = Dict;',
        'export type Currency = Dict | undefined;',
        'export type CurrencyInterface = Dict;',
        'export type PredictionOutcomeMarket = Dict;',
        'export type PredictionOutcomeHandle = Dict;',
    ].join ('\n') + '\n';

    const printVenue = (methods: string, extraGoConfig: any = {}, fileName = 'venue.ts', className = 'Venue'): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h105g01-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            const base = path.join (src, 'base');
            fs.mkdirSync (base, { 'recursive': true });
            fs.writeFileSync (path.join (base, 'types.ts'), TYPES);
            const baseCode = 'import { Dict, List, Str, Bool, Market, Currency } from \'./types\';\n'
                + 'export class BaseExchange {\n'
                + '    id: string = \'\';\n'
                + '    markets: Dict = {};\n'
                + '    fees: Dict = {};\n'
                + '    safeValue (o: any, k: any, d: any = undefined): any {\n        return o[k];\n    }\n'
                + '    safeString (o: any, k: any, d: Str = undefined): Str {\n        return d;\n    }\n'
                + '    safeStringLower (o: any, k: any, d: Str = undefined): Str {\n        return d;\n    }\n'
                + '    safeBool (o: any, k: any, d: Bool = undefined): Bool {\n        return d;\n    }\n'
                + '    safeDict (o: any, k: any, d: Dict = undefined): Dict {\n        return o[k];\n    }\n'
                + '    safeDict2 (o: any, k1: any, k2: any, d: Dict = undefined): Dict {\n        return o[k1];\n    }\n'
                + '    safeList (o: any, k: any, d: List = undefined): List {\n        return o[k];\n    }\n'
                + '    safeCurrency (id: Str = undefined, c: Currency = undefined): Currency {\n        return c;\n    }\n'
                + '    indexBy (a: any, k: string): Dict {\n        return {};\n    }\n'
                + '    omit (o: any, ...k: any[]): Dict {\n        return o;\n    }\n'
                + '    extend (...a: any[]): Dict {\n        return {};\n    }\n'
                + '    handleOptionAndParams (p: Dict, m: string, o: string, d: any = undefined): [any, Dict] {\n        return [ d, p ];\n    }\n'
                + '    handleParamString (p: Dict, k: string, d: Str = undefined): [Str, Dict] {\n        return [ d, p ];\n    }\n'
                + '    handleParamString2 (p: Dict, k1: string, k2: string, d: Str = undefined): [Str, Dict] {\n        return [ d, p ];\n    }\n'
                + '    handleParamBool (p: Dict, k: string, d: Bool = undefined): [Bool, Dict] {\n        return [ d, p ];\n    }\n'
                + '    handleNetworkCodeAndParams (p: Dict): [Str, Dict] {\n        return [ undefined, p ];\n    }\n'
                + '}\n';
            fs.writeFileSync (path.join (base, 'Exchange.ts'), baseCode);
            const relTypes = fileName.includes ('/') ? './types' : './base/types';
            const relBase = fileName.includes ('/') ? './Exchange' : './base/Exchange';
            const code = `import { Dict, List, Str, Bool, Market, MarketInterface, Currency, CurrencyInterface, PredictionOutcomeMarket, PredictionOutcomeHandle } from '${relTypes}';\n`
                + `import { BaseExchange } from '${relBase}';\n`
                + `export class ${className} extends BaseExchange {\n`
                + methods
                + '}\n';
            const full = path.join (src, fileName);
            fs.mkdirSync (path.dirname (full), { 'recursive': true });
            fs.writeFileSync (full, code);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, ...extraGoConfig } } as any);
            installCcxtGoHooks (t.goTranspiler);
            installCcxtGoLocalTypes (t.goTranspiler);
            installCcxtGoIndexableTypes (t.goTranspiler);
            installCcxtGoParamTypes (t.goTranspiler);
            installCcxtGoDictParams (t.goTranspiler);
            installCcxtGoGb05ParamTypes (t.goTranspiler);
            return t.transpileGoByPath (full).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };

    test ('SafeDict2Typed on indexBy JSON map and this.Fees lowers to native comma-ok lookups', () => {
        const out = printVenue (
            '    parseMarket (market: Dict): MarketInterface {\n'
            + '        const type = this.safeStringLower (market, \'instType\');\n'
            + '        const fees = this.safeDict2 (this.fees, type, \'trading\');\n'
            + '        const filters = this.safeList (market, \'filters\');\n'
            + '        const filtersByType = this.indexBy (filters, \'filterType\');\n'
            + '        const filterNotional = this.safeDict2 (filtersByType, \'MIN_NOTIONAL\', \'NOTIONAL\');\n'
            + '        return { \'taker\': this.safeString (fees, \'taker\'), \'min\': this.safeString (filterNotional, \'min\') } as MarketInterface;\n'
            + '    }\n'
        );
        expect (out).not.toContain ('SafeDict2Typed');
        expect (out).toContain ('fees, _ = this.Fees[*typeVar].(map[string]any)');
        expect (out).toContain ('fees, _ = this.Fees["trading"].(map[string]any)');
        expect (out).toContain ('filterNotional, _ = filtersByType["MIN_NOTIONAL"].(map[string]any)');
        expect (out).toContain ('filterNotional, _ = filtersByType["NOTIONAL"].(map[string]any)');
    });

    test ('SafeDict2 on unproven any container stays boxed (negative)', () => {
        const out = printVenue (
            '    readAny (box: any) {\n'
            + '        const inner = this.safeDict2 (box, \'a\', \'b\');\n'
            + '        return this.safeString (inner, \'x\');\n'
            + '    }\n'
        );
        expect (out).not.toContain ('box["a"].(map[string]any)');
    });

    test ('rfqConversionMarket lowers this.markets safeDict natively and returns map[string]any without MapTyped at callers', () => {
        const out = printVenue (
            '    rfqConversionMarket (fromCode: string, toCode: string): MarketInterface {\n'
            + '        const symbol = fromCode + \'.RFQ/\' + toCode;\n'
            + '        const market = this.safeDict (this.markets, symbol);\n'
            + '        if ((market === undefined) || (this.safeString (market, \'executionModel\') !== \'rfq\')) {\n'
            + '            throw new Error (\'missing\');\n'
            + '        }\n'
            + '        return market as MarketInterface;\n'
            + '    }\n'
            + '    useConversion (order: Dict) {\n'
            + '        const fromCode = this.safeString (order, \'from\');\n'
            + '        const toCode = this.safeString (order, \'to\');\n'
            + '        if ((fromCode === undefined) || (toCode === undefined)) {\n'
            + '            throw new Error (\'req\');\n'
            + '        }\n'
            + '        const market = this.rfqConversionMarket (fromCode, toCode);\n'
            + '        return this.safeString (market, \'base\');\n'
            + '    }\n'
        );
        expect (out).toContain ('func (this *Venue) RfqConversionMarket(fromCode string, toCode string) map[string]any');
        expect (out).toContain ('var market map[string]any');
        expect (out).toContain ('market, _ = this.Markets[symbol].(map[string]any)');
        expect (out).toContain ('var market map[string]any = this.RfqConversionMarket(*fromCode, *toCode)');
        expect (out).not.toContain ('MapTyped(');
    });

    test ('rfqConversionMarket mutating market stays safe (negative)', () => {
        const out = printVenue (
            '    rfqConversionMarket (fromCode: string, toCode: string): MarketInterface {\n'
            + '        const symbol = fromCode + \'.RFQ/\' + toCode;\n'
            + '        const market = this.safeDict (this.markets, symbol);\n'
            + '        market[\'mut\'] = 1;\n'
            + '        return market as MarketInterface;\n'
            + '    }\n'
        );
        expect (out).not.toContain ('this.Markets[symbol].(map[string]any)');
    });

    test ('getCurrencyFromChaincode types currency via GetArgMap and returns map[string]any without MapTyped at callers', () => {
        const out = printVenue (
            '    getCurrencyFromChaincode (networkizedCode: string, currency: Currency = undefined): CurrencyInterface {\n'
            + '        if (currency !== undefined) {\n'
            + '            return currency;\n'
            + '        }\n'
            + '        return this.safeCurrency (networkizedCode);\n'
            + '    }\n'
            + '    parseTx (networkizedCode: string, currency: Currency = undefined) {\n'
            + '        const currencyDefined = this.getCurrencyFromChaincode (networkizedCode, currency);\n'
            + '        return this.safeString (currencyDefined, \'code\');\n'
            + '    }\n'
        );
        expect (out).toContain ('func (this *Venue) GetCurrencyFromChaincode(networkizedCode string, optionalArgs ...any) map[string]any');
        expect (out).toContain ('var currency map[string]any = GetArgMap(optionalArgs, 0, nil)');
        expect (out).toContain ('var currencyDefined map[string]any = this.GetCurrencyFromChaincode(networkizedCode, currency)');
        expect (out).not.toContain ('MapTyped(');
    });

    test ('PredictionExchange outcome and safeOutcome lower this.outcomes lookups natively and type market via GetArgMap', () => {
        const out = printVenue (
            '    outcomes: Dict = {};\n'
            + '    outcomes_by_id: Dict = {};\n'
            + '    outcome (outcomeSymbol: Str): PredictionOutcomeMarket {\n'
            + '        if (outcomeSymbol === undefined) {\n'
            + '            throw new Error (\'req\');\n'
            + '        }\n'
            + '        if (outcomeSymbol in this.outcomes) {\n'
            + '            return this.safeValue (this.outcomes, outcomeSymbol);\n'
            + '        }\n'
            + '        if ((this.outcomes_by_id !== undefined) && (outcomeSymbol in this.outcomes_by_id)) {\n'
            + '            return this.safeValue (this.outcomes_by_id, outcomeSymbol);\n'
            + '        }\n'
            + '        throw new Error (\'missing\');\n'
            + '    }\n'
            + '    safeOutcome (outcomeIdOrSymbol: Str, market: Market = undefined): PredictionOutcomeHandle {\n'
            + '        if (outcomeIdOrSymbol !== undefined) {\n'
            + '            if ((this.outcomes !== undefined) && (outcomeIdOrSymbol in this.outcomes)) {\n'
            + '                return this.safeValue (this.outcomes, outcomeIdOrSymbol);\n'
            + '            }\n'
            + '            if ((this.outcomes_by_id !== undefined) && (outcomeIdOrSymbol in this.outcomes_by_id)) {\n'
            + '                return this.safeValue (this.outcomes_by_id, outcomeIdOrSymbol);\n'
            + '            }\n'
            + '        }\n'
            + '        if (market !== undefined) {\n'
            + '            return market;\n'
            + '        }\n'
            + '        const outcomeObjValue: any = { \'outcome\': outcomeIdOrSymbol };\n'
            + '        return outcomeObjValue;\n'
            + '    }\n'
            + '    caller (row: Dict) {\n'
            + '        const sym = this.safeString (row, \'sym\');\n'
            + '        this.outcome (sym);\n'
            + '        return this.safeOutcome (sym);\n'
            + '    }\n',
            { 'predictionMapFields': [ 'Outcomes', 'Outcomes_by_id' ], 'unifiedNullableStringParams': { 'outcome': [ 0 ], 'safeOutcome': [ 0 ] } },
            'base/PredictionExchange.ts',
            'PredictionExchange'
        );
        expect (out).toContain ('var outcome, _ = this.Outcomes[*outcomeSymbol].(map[string]any)');
        expect (out).toContain ('var outcome, _ = this.Outcomes_by_id[*outcomeSymbol].(map[string]any)');
        expect (out).toContain ('var outcome, _ = this.Outcomes[*outcomeIdOrSymbol].(map[string]any)');
        expect (out).toContain ('var outcome, _ = this.Outcomes_by_id[*outcomeIdOrSymbol].(map[string]any)');
        expect (out).toContain ('var market map[string]any = GetArgMap(optionalArgs, 0, nil)');
        expect (out).not.toContain ('this.SafeValue(this.Outcomes');
    });

    test ('PredictionExchange outcome with unguarded key keeps SafeValue (negative)', () => {
        const out = printVenue (
            '    outcomes: Dict = {};\n'
            + '    outcome (outcomeSymbol: Str): PredictionOutcomeMarket {\n'
            + '        return this.safeValue (this.outcomes, outcomeSymbol);\n'
            + '    }\n',
            { 'predictionMapFields': [ 'Outcomes', 'Outcomes_by_id' ], 'unifiedNullableStringParams': { 'outcome': [ 0 ], 'safeOutcome': [ 0 ] } },
            'base/PredictionExchange.ts',
            'PredictionExchange'
        );
        expect (out).toContain ('this.SafeValue(this.Outcomes, outcomeSymbol)');
    });

    test ('dict-pair return local rebind keeps map[string]any without MapTyped', () => {
        const out = printVenue (
            '    orderRequest (params: Dict = {}): [Dict, Dict] {\n'
            + '        const result: Dict = {};\n'
            + '        let queryOmitted: Dict = params;\n'
            + '        let flag: any = undefined;\n'
            + '        [ flag, queryOmitted ] = this.handleOptionAndParams (queryOmitted, \'orderRequest\', \'flag\');\n'
            + '        queryOmitted = this.omit (queryOmitted, \'extra\');\n'
            + '        return [ result, queryOmitted ];\n'
            + '    }\n'
        );
        expect (out).toContain ('var queryOmitted map[string]any = params');
        expect (out).not.toContain ('MapTyped(queryOmitted)');
    });

    test ('safeDict2 on awaited request-stub map and chained safeDict lowers natively without crashing', () => {
        const out = printVenue (
            '    privatePostDeposit (params = {}): Promise<Dict> {\n'
            + '        return this.request (\'deposit\', \'private\', \'POST\', params);\n'
            + '    }\n'
            + '    async fetchDep (params: Dict = {}): Promise<Dict> {\n'
            + '        const response = await this.privatePostDeposit (params);\n'
            + '        const data = this.safeDict2 (response, \'data\', \'transfer\', {});\n'
            + '        const result = this.safeDict (response, \'result\', {});\n'
            + '        const book = this.safeDict2 (result, \'book\', \'orderbook_p\', {});\n'
            + '        return this.extend (data, book);\n'
            + '    }\n'
        );
        expect (out).toContain ('data, _ = response["data"].(map[string]any)');
        expect (out).toContain ('book, _ = result["book"].(map[string]any)');
        expect (out).not.toContain ('SafeDict2Typed(');
    });

    test ('ternary join omitting a nil-joined params map keeps map[string]any across HandleParamBool rebind', () => {
        const out = printVenue (
            '    createOrderReq (params: Dict = {}): Dict {\n'
            + '        let paramsRequest = undefined;\n'
            + '        let mode = \'unified\';\n'
            + '        [ mode, paramsRequest ] = this.handleOptionStringAndParams (params, \'createOrder\', \'mode\', mode);\n'
            + '        const tif = this.safeString (paramsRequest, \'tif\');\n'
            + '        let paramsOmitted: Dict = (tif !== undefined) ? this.omit (paramsRequest, \'tif\') : paramsRequest;\n'
            + '        let hedged: Bool = false;\n'
            + '        [ hedged, paramsOmitted ] = this.handleParamBool (paramsOmitted, \'hedged\', false);\n'
            + '        paramsOmitted = this.omit (paramsOmitted, [ \'hedged\' ]);\n'
            + '        return this.extend ({ \'mode\': mode, \'hedged\': hedged }, paramsOmitted);\n'
            + '    }\n'
        );
        expect (out).toContain ('var paramsOmitted map[string]any');
        expect (out).toContain ('paramsOmitted = this.OmitDict(paramsRequest, "tif")');
    });
});
