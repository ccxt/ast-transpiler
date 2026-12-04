import { Transpiler } from '../src/transpiler';

const config = {
    'verbose': false,
    'csharp': {
        'parser': { 'NUM_LINES_END_FILE': 0 },
    },
};

describe ('h142c06 C# Array.isArray bound list arg', () => {
    test ('positive: binds responseAsList when Array.isArray guards this.parseTrades(response, ...)', () => {
        const ts =
            'class ex {\n' +
            '    parseTrades (trades: any, market?: any) { return trades; }\n' +
            '    fetchMyTrades (response: any, market: any) {\n' +
            '        if (Array.isArray (response)) {\n' +
            '            return this.parseTrades (response, market);\n' +
            '        }\n' +
            '        return [];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('if ((response is IList<object> responseAsList))');
        expect (out).toContain ('return this.parseTrades(responseAsList, market);');
    });

    test ('positive: binds responseAsList for parseFundingRates and paramsAsList for arraySlice', () => {
        const ts =
            'class ex {\n' +
            '    parseFundingRates (rates: any, symbols?: any) { return rates; }\n' +
            '    arraySlice (arr: any, start: number) { return arr; }\n' +
            '    fetchFundingRates (response: any, symbols: any) {\n' +
            '        if (Array.isArray (response)) {\n' +
            '            return this.parseFundingRates (response, symbols);\n' +
            '        }\n' +
            '        return this.parseFundingRates ([ response ], symbols);\n' +
            '    }\n' +
            '    sign (params: any) {\n' +
            '        let query: any = null;\n' +
            '        if (Array.isArray (params)) {\n' +
            '            query = this.arraySlice (params, 1);\n' +
            '        }\n' +
            '        return query;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('if ((response is IList<object> responseAsList))');
        expect (out).toContain ('return this.parseFundingRates(responseAsList, symbols);');
        expect (out).toContain ('if ((parameters is IList<object> parametersAsList))');
        expect (out).toContain ('query = this.arraySlice(parametersAsList, 1);');
    });

    test ('positive: binds feeAsList and rawCurrencyAsList for parseDepositWithdrawFeeEntries and parseCurrencyEntries', () => {
        const ts =
            'class ex {\n' +
            '    parseDepositWithdrawFeeEntries (entries: any, currency?: any) { return entries; }\n' +
            '    parseCurrencyEntries (entries: any) { return entries; }\n' +
            '    parseDepositWithdrawFee (fee: any, currency: any) {\n' +
            '        if (Array.isArray (fee)) {\n' +
            '            return this.parseDepositWithdrawFeeEntries (fee, currency);\n' +
            '        }\n' +
            '        return null;\n' +
            '    }\n' +
            '    parseCurrency (rawCurrency: any) {\n' +
            '        if (Array.isArray (rawCurrency)) {\n' +
            '            return this.parseCurrencyEntries (rawCurrency);\n' +
            '        }\n' +
            '        return null;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('if ((fee is IList<object> feeAsList))');
        expect (out).toContain ('return this.parseDepositWithdrawFeeEntries(feeAsList, currency);');
        expect (out).toContain ('if ((rawCurrency is IList<object> rawCurrencyAsList))');
        expect (out).toContain ('return this.parseCurrencyEntries(rawCurrencyAsList);');
    });

    test ('negative: does NOT bind when Array.isArray guards an unconfigured method', () => {
        const ts =
            'class ex {\n' +
            '    otherMethod (trades: any, market?: any) { return trades; }\n' +
            '    fetchMyTrades (response: any, market: any) {\n' +
            '        if (Array.isArray (response)) {\n' +
            '            return this.otherMethod (response, market);\n' +
            '        }\n' +
            '        return [];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).not.toContain ('responseAsList');
        expect (out).toContain ('return this.otherMethod(response, market);');
    });

    test ('negative: does NOT bind when response is reassigned inside the if branch', () => {
        const ts =
            'class ex {\n' +
            '    parseTrades (trades: any, market?: any) { return trades; }\n' +
            '    fetchMyTrades (response: any, market: any) {\n' +
            '        if (Array.isArray (response)) {\n' +
            '            response = [];\n' +
            '            return this.parseTrades (response, market);\n' +
            '        }\n' +
            '        return [];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).not.toContain ('responseAsList');
    });
});
