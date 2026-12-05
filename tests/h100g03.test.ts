import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h100g03: the symbols slot of a typed ticker-cache filter is a []string', () => {
    const BASE = 'type Dictionary<T> = { [key: string]: T };\n'
        + 'type Str = string | undefined;\n'
        + 'class Ticker { symbol: string; }\n'
        + 'class Exchange {\n'
        + '    tickers: Dictionary<Ticker> = {};\n'
        + '    bidsasks: Dictionary<Ticker> = {};\n'
        + '    other: any = {};\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o[k]; }\n'
        + '    filterByArray (objects: any, key: any, values: any = undefined, indexed = true): any { return objects; }\n'
        + '    remove0xPrefix (hexData: any): string { return hexData; }\n'
        + '}\n'
        + 'export default Exchange;\n';
    const VENUE = "import Exchange from '../base/Exchange.js';\n"
        + 'type Str = string | undefined;\n'
        + 'class x extends Exchange {\n'
        + '    a (market: any) {\n'
        + "        const symbol: string = this.safeString (market, 'symbol', '');\n"
        + "        return this.filterByArray (this.bidsasks, 'symbol', [ symbol ]);\n"
        + '    }\n'
        + '    b (rows: any[]) {\n'
        + '        const found: string[] = [];\n'
        + '        for (let i = 0; i < rows.length; i++) {\n'
        + "            const symbol: string = this.safeString (rows[i], 'symbol', '');\n"
        + '            found.push (symbol);\n'
        + '        }\n'
        + "        return this.filterByArray (this.tickers, 'symbol', found);\n"
        + '    }\n'
        + '    c (market: any) {\n'
        + "        return this.filterByArray (this.bidsasks, 'symbol', [ market['symbol'] ]);\n"
        + '    }\n'
        + '    d (rows: any[]) {\n'
        + '        const kept: string[] = [];\n'
        + "        kept.push ('a');\n"
        + "        return this.filterByArray (this.other, 'symbol', kept);\n"
        + '    }\n'
        + '    e (rows: any[]) {\n'
        + '        const ids: string[] = [];\n'
        + "        ids.push ('a');\n"
        + "        return this.filterByArray (this.tickers, 'id', ids);\n"
        + '    }\n'
        + '    f () {\n'
        + "        return this.filterByArray (this.tickers, 'symbol', []);\n"
        + '    }\n'
        + '    hexToRlpBytes (hexValue: Str): string {\n'
        + '        if (hexValue === undefined) {\n'
        + "            return '';\n"
        + '        }\n'
        + '        const h = this.remove0xPrefix (hexValue);\n'
        + '        return h;\n'
        + '    }\n'
        + '    h (tx: any) {\n'
        + "        return this.hexToRlpBytes (this.safeString (tx, 'value', '0x0')) + this.hexToRlpBytes (this.safeString (tx, 'nonce'));\n"
        + '    }\n'
        + '    g (row: any) {\n'
        + "        const hex = this.safeString ([ row ], 0);\n"
        + '        return this.hexToRlpBytes (hex);\n'
        + '    }\n'
        + '}\n';
    const print = (table: any): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h100g03-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'pro'), { 'recursive': true });
            const file = path.join (dir, 'ts', 'src', 'pro', 'x.ts');
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (file, VENUE);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'unifiedNullableStringParams': table } });
            installCcxtGoHooks (t.goTranspiler);
            const content = t.transpileGoByPath (file).content;
            if (process.env.H100G03_DUMP) { fs.writeFileSync (process.env.H100G03_DUMP, content); }
            return content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    let out = '';
    beforeAll (() => {
        out = print ({ 'hexToRlpBytes': [ 0 ] });
    });
    const fn = (text: string, name: string) => {
        const start = text.search (new RegExp ('func \\(this \\*x\\) ' + name + '\\('));
        const next = text.indexOf ('\nfunc ', start + 1);
        return text.slice (start, (next < 0) ? text.length : next);
    };
    test ('positive: a literal of Go strings in the symbols slot prints the []string literal', () => {
        expect (fn (out, 'A')).toContain ('this.FilterTickersBySymbol(this.Bidsasks, []string{symbol})');
        expect (fn (out, 'A')).not.toContain ('[]any{symbol}');
    });
    test ('positive: a string[] local handed to the symbols slot keeps []string', () => {
        expect (fn (out, 'B')).toContain ('var found []string = []string{}');
        expect (fn (out, 'B')).toContain ('this.FilterTickersBySymbol(this.Tickers, found)');
    });
    test ('negative: a literal holding a boxed element stays as it printed', () => {
        expect (fn (out, 'C')).not.toContain ('[]string{');
    });
    test ('negative: a filter over another field keeps the boxed list', () => {
        expect (fn (out, 'D')).not.toContain ('var kept []string');
        expect (fn (out, 'D')).not.toContain ('FilterTickersBySymbol');
    });
    test ('negative: a filter on another key keeps the boxed list', () => {
        expect (fn (out, 'E')).not.toContain ('var ids []string');
        expect (fn (out, 'E')).not.toContain ('FilterTickersBySymbol');
    });
    test ('negative: an empty literal is left alone', () => {
        expect (fn (out, 'F')).not.toContain ('[]string{}');
    });
    test ('a tabled Str slot nil-tests natively and takes the pointer local', () => {
        expect (fn (out, 'HexToRlpBytes')).toContain ('HexToRlpBytes(hexValue *string)');
        expect (fn (out, 'HexToRlpBytes')).toContain ('if hexValue == nil {');
        expect (fn (out, 'HexToRlpBytes')).not.toContain ('IsEqual(');
        expect (fn (out, 'G')).toContain ('this.HexToRlpBytes(hex)');
        expect (out).not.toContain ('SafeStringPtr(');
        expect (out).not.toContain ('DerefScalar(');
    });
});
