import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('a nil-declared *string local compared with a const safeString local', () => {
    const PRELUDE = 'type Dict = { [key: string]: any };\n'
        + 'type Str = string | undefined;\n'
        + 'class Base {\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
        + '    safeValue (o: any, k: any, d: any = undefined): any { return d; }\n'
        + '    marketId (symbol: Str): Str { return symbol; }\n'
        + '}\n';
    const go = (body: string): string => {
        const t = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGo (PRELUDE + 'class V extends Base {\n' + body + '}\n').content;
    };
    const method = (other: string, test: string, extra = ''): string => '    f (info: Dict, symbol: Str = undefined, boxed: any = undefined): any {\n'
        + '        let marketId: Str = undefined;\n'
        + '        if (symbol !== undefined) {\n'
        + '            marketId = this.marketId (symbol);\n'
        + '        }\n'
        + other
        + extra
        + '        if (' + test + ') {\n'
        + '            return 1;\n'
        + '        }\n'
        + '        return 0;\n'
        + '    }\n';
    const SUBTYPE = "        const subtype = this.safeString (info, 'subtype');\n";

    test ('equality prints the nil-aware pointer compare', () => {
        const out = go (method (SUBTYPE, 'subtype === marketId'));
        expect (out).toContain ('var marketId *string = nil');
        expect (out).toContain ('marketId = this.MarketId(symbol)');
        expect (out).toContain ('subtype == marketId || (subtype != nil && marketId != nil && *subtype == *marketId)');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('inequality with the local on the left prints the nil-aware pointer compare', () => {
        const out = go (method (SUBTYPE, 'marketId !== subtype'));
        expect (out).toContain ('var marketId *string = nil');
        expect (out).toContain ('marketId != subtype && (marketId == nil || subtype == nil || *marketId != *subtype)');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('a nil test of the local beside the compare stays native', () => {
        const out = go (method (SUBTYPE, '(marketId !== undefined) && (subtype === marketId)'));
        expect (out).toContain ('var marketId *string = nil');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('a compare with an untyped parameter keeps the box', () => {
        const out = go (method ('', 'boxed === marketId'));
        expect (out).toContain ('var marketId any = nil');
        expect (out).toContain ('IsEqual(boxed, marketId)');
    });
    test ('a compare with a safeValue local (wrong kind) keeps the box', () => {
        const out = go (method ("        const subtype = this.safeValue (info, 'subtype');\n", 'subtype === marketId'));
        expect (out).toContain ('var marketId any = nil');
        expect (out).toContain ('IsEqual(subtype, marketId)');
    });
    test ('a compare with a rebindable safeString local keeps the box', () => {
        const out = go (method ("        let subtype = this.safeString (info, 'subtype');\n        subtype = boxed;\n", 'subtype === marketId'));
        expect (out).toContain ('var marketId any = nil');
        expect (out).toContain ('IsEqual(subtype, marketId)');
    });
    test ('the local rewritten from an untyped value keeps the box', () => {
        const out = go (method (SUBTYPE, 'subtype === marketId', '        marketId = boxed;\n'));
        expect (out).toContain ('var marketId any = nil');
        expect (out).toContain ('IsEqual(subtype, marketId)');
    });
});
