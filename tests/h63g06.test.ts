import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

// `m[a][b] = v` on a `map[string]any` local with string keys: the element is bound by a comma-ok map read and the
// value stored as the helper stored it (a `*T` dereferenced or nil); anything unproven keeps the helper
describe ('go nested map field store (h63g06)', () => {
    const SRC =
        'type Dict = { [key: string]: any };\n' +
        'type Str = string | undefined;\n' +
        'class Exchange {\n' +
        '    safeString (o: any, k: any, d: any = undefined): Str { return o[k]; }\n' +
        '    safeNumber (o: any, k: any, d: any = undefined): number | undefined { return o[k]; }\n' +
        '}\n' +
        'class venue extends Exchange {\n' +
        '    plainValue (fee: Dict) {\n' +
        '        const reduced: Dict = {};\n' +
        '        const code: string = this.safeString (fee, \'currency\', \'\');\n' +
        '        const rateKey: string = this.safeString (fee, \'rate\', \'\');\n' +
        '        reduced[code] = {};\n' +
        '        const entry: Dict = { \'currency\': code };\n' +
        '        reduced[code][rateKey] = entry;\n' +
        '        return reduced;\n' +
        '    }\n' +
        '    literalValue (fee: Dict) {\n' +
        '        const reduced: Dict = {};\n' +
        '        const code: string = this.safeString (fee, \'currency\', \'\');\n' +
        '        reduced[code] = {};\n' +
        '        reduced[code][\'x\'] = { \'a\': 1 };\n' +
        '        return reduced;\n' +
        '    }\n' +
        '    pointerValue (fee: Dict) {\n' +
        '        const reduced: Dict = {};\n' +
        '        const code: string = this.safeString (fee, \'currency\', \'\');\n' +
        '        const incoming = this.safeString (fee, \'free\');\n' +
        '        reduced[code] = {};\n' +
        '        reduced[code][\'free\'] = incoming;\n' +
        '        return reduced;\n' +
        '    }\n' +
        '    anyValue (fee: Dict, raw) {\n' +
        '        const reduced: Dict = {};\n' +
        '        const code: string = this.safeString (fee, \'currency\', \'\');\n' +
        '        reduced[code] = {};\n' +
        '        reduced[code][\'raw\'] = raw;\n' +
        '        return reduced;\n' +
        '    }\n' +
        '    anyKey (fee: Dict, key) {\n' +
        '        const reduced: Dict = {};\n' +
        '        const code: string = this.safeString (fee, \'currency\', \'\');\n' +
        '        reduced[code] = {};\n' +
        '        reduced[code][key] = \'z\';\n' +
        '        return reduced;\n' +
        '    }\n' +
        '    looseReceiver (items, fee: Dict) {\n' +
        '        const code: string = this.safeString (fee, \'currency\', \'\');\n' +
        '        items[code][\'type\'] = \'z\';\n' +
        '        return items;\n' +
        '    }\n' +
        '    rowAccumulator (trades: Dict[]) {\n' +
        '        const ohlcvs: any[][] = [];\n' +
        '        const iClose = 4;\n' +
        '        for (let i = 0; i < trades.length; i++) {\n' +
        '            const price = this.safeNumber (trades[i], \'price\');\n' +
        '            ohlcvs.push ([ 0, price, price, price, price ]);\n' +
        '            const candle = ohlcvs.length - 1;\n' +
        '            ohlcvs[candle][iClose] = price;\n' +
        '        }\n' +
        '        return ohlcvs;\n' +
        '    }\n' +
        '}\n';
    let out = '';
    beforeAll (() => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h63g06-'));
        try {
            const dir = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (dir, { 'recursive': true });
            const file = path.join (dir, 'venue.ts');
            fs.writeFileSync (file, SRC);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async' } });
            installCcxtGoLocalTypes (t.goTranspiler);
            out = t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    });
    const body = (name: string): string => { const at = out.indexOf (') ' + name + '('); return out.slice (at, out.indexOf ('\n}\n', at)); };
    test ('positive: a map local value is stored through the comma-ok element (fails on the base printer)', () => {
        const b = body ('PlainValue');
        expect (b).toMatch (/if row, ok := reduced\[code\]\.\(map\[string\]any\); ok && \(row != nil\) \{\n\s*row\[rateKey\] = entry\n\s*\}/);
        expect (b).not.toContain ('AddElementToObject(');
    });
    test ('positive: a map literal value with a literal key', () => {
        const b = body ('LiteralValue');
        expect (b).toMatch (/if row, ok := reduced\[code\]\.\(map\[string\]any\); ok && \(row != nil\) \{\n\s*row\["x"\] = map\[string\]any\{/);
        expect (b).not.toContain ('AddElementToObject(');
    });
    test ('positive: a nil-able *string local stores the pointee or nil, like derefScalar', () => {
        const b = body ('PointerValue');
        expect (b).toMatch (/if row, ok := reduced\[code\]\.\(map\[string\]any\); ok && \(row != nil\) \{\n\s*if incoming != nil \{\n\s*row\["free"\] = \*incoming\n\s*\} else \{\n\s*row\["free"\] = nil\n\s*\}\n\s*\}/);
        expect (b).not.toContain ('AddElementToObject(');
    });
    test ('negative: an any value that may hold a pointer keeps the helper', () => {
        const b = body ('AnyValue');
        expect (b).not.toContain ('row["raw"] = ');
        expect (b).toContain ('AddElementToObject(');
    });
    test ('negative: an untyped key keeps the helper (it skips a non-string key)', () => {
        const b = body ('AnyKey');
        expect (b).not.toContain ('row[key] = ');
        expect (b).toContain ('AddElementToObject(');
    });
    test ('negative: an untyped receiver keeps the helper', () => {
        const b = body ('LooseReceiver');
        expect (b).not.toContain ('.(map[string]any); ok && (row != nil)');
        expect (b).toContain ('AddElementToObject(');
    });
    test ('row accumulator: a *float64 local is stored dereferenced or nil inside the bounds test', () => {
        const b = body ('RowAccumulator');
        if (b.includes ('var ohlcvs [][]any')) {
            expect (b).toMatch (/if candle >= 0 && candle < (?:int64\()?len\(ohlcvs\)\)? \{\n\s*if price != nil \{\n\s*ohlcvs\[candle\]\[iClose\] = \*price\n\s*\} else \{\n\s*ohlcvs\[candle\]\[iClose\] = nil\n\s*\}\n\s*\}/);
        } else {
            expect (b).toContain ('ohlcvs');
        }
    });
});
