import { Transpiler } from '../src/transpiler';

// `tf in this.ohlcvs[symbol]` where tf is a defaulted `string` parameter (bound by GetArgString): a plain Go string key
describe ('h59g09: a GetArgString-bound parameter keys an ohlcv book natively', () => {
    const head = 'type Str = string | undefined;\nclass BaseExchange {\n    ohlcvs = {};\n    safeString (o, k, d = undefined): Str { return o[k]; }\n';
    const go = (body: string) => new Transpiler ({ 'verbose': false }).transpileGo (head + body + '}\n').content;
    const open = "        const symbol: string = this.safeString (o, 's', '');\n        if (!(symbol in this.ohlcvs)) {\n            this.ohlcvs[symbol] = {};\n        }\n";
    test ('a defaulted string parameter reads the book with comma-ok', () => {
        const out = go ("    w (o: any, timeframe: string = '1m') {\n" + open + '        if (!(timeframe in this.ohlcvs[symbol])) {\n            return 1;\n        }\n        return 0;\n    }\n');
        expect (out).toContain ('var timeframe string = GetArgString(optionalArgs, 0, "1m")');
        expect (out).toContain ('if _, ok := this.Ohlcvs[symbol][timeframe]; !ok {');
        expect (out).not.toContain ('InOp(this.Ohlcvs[symbol], timeframe)');
    });
    test ('negative: an optional Str parameter may be nil and keeps the helper', () => {
        const out = go ('    w (o: any, timeframe: Str = undefined) {\n' + open + '        if (!(timeframe in this.ohlcvs[symbol])) {\n            return 1;\n        }\n        return 0;\n    }\n');
        expect (out).toContain ('InOp(');
        expect (out).not.toContain ('this.Ohlcvs[symbol][timeframe]');
    });
    test ('negative: an any parameter (wrong kind possible) keeps the helper', () => {
        const out = go ('    w (o: any, timeframe: any = undefined) {\n' + open + '        if (!(timeframe in this.ohlcvs[symbol])) {\n            return 1;\n        }\n        return 0;\n    }\n');
        expect (out).toContain ('InOp(');
        expect (out).not.toContain ('this.Ohlcvs[symbol][timeframe]');
    });
    test ('negative: an unguarded *string local key keeps the helper', () => {
        const out = go ("    w (o: any) {\n" + open + "        const timeframe = this.safeString (o, 'tf');\n        if (!(timeframe in this.ohlcvs[symbol])) {\n            return 1;\n        }\n        return 0;\n    }\n");
        expect (out).toContain ('InOp(');
        expect (out).not.toContain ('this.Ohlcvs[symbol][*timeframe]');
    });
    test ('negative: a reassigned defaulted parameter is not a GetArgString binding and keeps the helper', () => {
        const out = go ("    w (o: any, timeframe: string = '1m') {\n        timeframe = this.safeString (o, 'tf');\n" + open + '        if (!(timeframe in this.ohlcvs[symbol])) {\n            return 1;\n        }\n        return 0;\n    }\n');
        expect (out.includes ('this.Ohlcvs[symbol][timeframe]') && !out.includes ('var timeframe string')).toBe (false);
    });
});
