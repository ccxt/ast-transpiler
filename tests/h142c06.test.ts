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

    test ('positive: binds renamed identifier (params -> parameters) for parseTrades', () => {
        const ts =
            'class ex {\n' +
            '    parseTrades (trades: any, market?: any) { return trades; }\n' +
            '    fetchMyTrades (params: any, market: any) {\n' +
            '        if (Array.isArray (params)) {\n' +
            '            return this.parseTrades (params, market);\n' +
            '        }\n' +
            '        return [];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('if ((parameters is IList<object> parametersAsList))');
        expect (out).toContain ('return this.parseTrades(parametersAsList, market);');
    });

    test ('positive: binds responseAsList when Array.isArray guards this.parseFundingRates(response, ...) with else branch', () => {
        const ts =
            'class ex {\n' +
            '    parseFundingRates (response: any, symbols?: any) { return response; }\n' +
            '    fetchFundingRates (response: any, symbols: any) {\n' +
            '        if (Array.isArray (response)) {\n' +
            '            return this.parseFundingRates (response, symbols);\n' +
            '        } else {\n' +
            '            return this.parseFundingRates ([ response ], symbols);\n' +
            '        }\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('if ((response is IList<object> responseAsList))');
        expect (out).toContain ('return this.parseFundingRates(responseAsList, symbols);');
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
