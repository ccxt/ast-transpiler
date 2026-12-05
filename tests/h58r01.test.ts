import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks, CCXT_GO_STRING_PTR_METHOD_NAMES } from '../src/transpiler';

// In the base file a two-map-arm ternary local read through `this.safeString (x, key)` stays a typed Go map.
describe ('h58r01 base map ternary read through safeString', () => {
    const method = (use: string) => [
        '    findTimeframe (timeframe: Str, timeframes: Dict = undefined) {',
        '        const timeframesResolved: Dict = (timeframes === undefined) ? this.timeframes : timeframes;',
        '        const keys = Object.keys (timeframesResolved);',
        '        for (let i = 0; i < keys.length; i++) {',
        '            const key = keys[i];',
        '            if (this.safeString (timeframesResolved, key) === timeframe) {',
        '                return key;',
        '            }',
        '        }',
        use,
        '        return undefined;',
        '    }',
    ].join ('\n') + '\n';
    const fields = '    timeframes: Dict = {};\n    safeString (a, b, c?): string { return \'\'; }\n    note (a: any): any { return a; }\n';
    const types = 'type Dict = {[key: string]: any};\ntype Str = string | undefined;\n';
    const print = (inBase: boolean, use: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h58r01-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), 'export class Exchange {\n' + fields + (inBase ? method (use) : '') + '}\n' + types);
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import { Exchange } from \'./base/Exchange\';\n' + types + 'export class ex extends Exchange {\n' + (inBase ? '' : method (use)) + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, inBase ? path.join ('base', 'Exchange.ts') : 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const TYPED = '\tvar timeframesResolved map[string]any\n\tif timeframes == nil {\n\t\ttimeframesResolved = this.Timeframes\n\t} else {\n\t\ttimeframesResolved = timeframes\n\t}\n';
    test ('the base local keeps its map type and the native key loop (fails on the base printer)', () => {
        const out = print (true, '');
        expect (out).toContain (TYPED);
        expect (out).toContain ('this.SafeString(timeframesResolved, key)');
        expect (out).not.toContain ('ObjectKeys(timeframesResolved)');
    });
    test ('a nil test of the base local keeps the box', () => {
        const out = print (true, '        if (timeframesResolved === undefined) { return \'x\'; }');
        expect (out).not.toContain ('var timeframesResolved map[string]any');
    });
    test ('a hand-off of the base local into a non-reader call keeps the box', () => {
        const out = print (true, '        this.note (timeframesResolved);');
        expect (out).not.toContain ('var timeframesResolved map[string]any');
    });
    test ('the same read in a venue file keeps the box', () => {
        const out = print (false, '');
        expect (out).not.toContain ('var timeframesResolved map[string]any');
    });
    test ('the renamed onetrading lookup is in the *string family', () => {
        expect (CCXT_GO_STRING_PTR_METHOD_NAMES).toContain ('FindTimeframeByGranularity');
    });
});
