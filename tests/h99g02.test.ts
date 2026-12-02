import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('go Dict row read from a []any local or a base table prints the comma-ok read without MapTyped', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h99g02-'));
    afterAll(() => { fs.rmSync(tmp, { 'recursive': true, 'force': true }); });
    const base = (members: string): string => {
        const dir = fs.mkdtempSync(path.join(tmp, 'case-'));
        const cwd = process.cwd();
        try {
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync(path.join(dir, 'go', 'v4'), { 'recursive': true });
            const file = path.join(dir, 'ts', 'src', 'base', 'Exchange.ts');
            fs.writeFileSync(file, 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nexport default class Exchange {\n    id: string = \'\';\n    currencies: Dict = {};\n    markets: Dict = {};\n'
                + '    toArray (a: any): any[] { return a; }\n    safeString (a: any, b: any, c: any = undefined): Str { return a; }\n    safeValue (a: any, b: any, c: any = undefined): any { return a; }\n'
                + '    safeDict (a: any, b: any, c: any = undefined): Dict { return a; }\n' + members + '}\n');
            process.chdir(dir);
            const t: any = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(file).content;
        } finally {
            process.chdir(cwd);
        }
    };
    const reduce = (listDecl: string, rowDecl: string) => '    reduceFees (fees: any) {\n        const reduced: Dict = {};\n' + listDecl
        + '        for (let i = 0; i < feesList.length; i++) {\n            ' + rowDecl + "\n            const code = this.safeString (fee, 'currency');\n            const cost = this.safeString (fee, 'cost');\n"
        + "            if (cost === undefined) {\n                continue;\n            }\n            const newFee: Dict = {\n                'currency': code,\n                'cost': cost,\n            };\n"
        + "            if (code !== undefined) {\n                reduced[code] = newFee;\n            }\n        }\n        return reduced;\n    }\n";
    const precision = (read: string) => "    currencyToPrecision (code: Str, fee: any): any {\n        if (code === undefined) {\n            throw new Error (this.id + ' requires a code argument');\n        }\n        "
        + read + "\n        const networks = this.safeDict (currency, 'networks', {});\n        return this.safeValue (networks, 'precision', fee);\n    }\n";
    const typedList = '        const feesList = this.toArray (fees);\n';
    test('a row of a const []any local is the comma-ok read (fails on the base printer)', () => {
        const out = base(reduce(typedList, 'const fee = feesList[i];'));
        expect(out).toContain('\t\tvar fee, _ = feesList[i].(map[string]any)\n');
        expect(out).not.toContain('MapTyped(feesList[i])');
    });
    const guarded = (rowDecl: string, extra = '') => reduce(typedList, rowDecl + "\n            const label = (this.safeString (fee, 'currency') !== undefined) ? 'x' : i.toString ();\n            reduced[label] = this.safeString (fee, 'cost');" + extra);
    test('the same row read with the index also read through toString stays the bare comma-ok read', () => {
        const out = base(guarded('const fee = feesList[i];'));
        expect(out).toContain('\t\tvar fee, _ = feesList[i].(map[string]any)\n');
        expect(out).not.toContain('MapTyped(');
    });
    test('negative: an index written in the loop body keeps the guarded read', () => {
        const out = base(guarded('const fee = feesList[i];', '\n            i = i + 1;'));
        expect(out).not.toContain('var fee, _ = feesList[i].(map[string]any)');
    });
    test('negative: a row of an untyped (any) receiver keeps its printed read', () => {
        const out = base(reduce('        const feesList = fees;\n', 'const fee = feesList[i];'));
        expect(out).not.toContain('var fee, _ = feesList[i].(map[string]any)');
    });
    test('negative: a reassigned (let) list is not proven by its declaration', () => {
        const out = base(reduce('        let feesList = this.toArray (fees);\n        feesList = this.toArray (feesList);\n', 'const fee = feesList[i];'));
        expect(out).not.toContain('var fee, _ = feesList[i].(map[string]any)');
    });
    test('negative: a missing-key / wrong-kind read through a non-identifier index keeps its printed read', () => {
        const out = base(reduce(typedList, 'const fee = feesList[i + 1];'));
        expect(out).not.toContain('.(map[string]any)');
    });
    test('negative: a boxed (nil-able) key into the currencies table keeps the helper read', () => {
        const out = base(precision('const currency = this.currencies[code];'));
        expect(out).not.toContain('var currency, _ = this.Currencies');
    });
    test('negative: a table that is not a base row table keeps its printed read', () => {
        const out = base(precision('const currency = this.safeDict (this.markets, code);'));
        expect(out).not.toContain('var currency, _ = this.Currencies');
    });
});
