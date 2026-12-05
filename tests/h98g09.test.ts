import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// the base `parsedFeeAndFees` pair is declared `[]any` in Go: a destructured slot every return stores plain reads as the bare index
describe('h98g09: slots of the base parsedFeeAndFees pair', () => {
    const HEAD = 'type Dict = {[key: string]: any};\nexport default class Exchange {\n'
        + '    safeDict (a, b, c?): any { return undefined; }\n'
        + '    extend (...args: any[]): any { return {}; }\n'
        + '    other (a, b): any { return a; }\n';
    const CALLER = '    m (trade: Dict) {\n        const [ resultFee, resultFees ] = this.NAME (trade);\n        return this.other (resultFee, resultFees);\n    }\n';
    const print = (producer: string, name = 'parsedFeeAndFees'): string => {
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h98g09-'));
        try {
            const src = path.join(tmp, 'ts', 'src', 'base');
            fs.mkdirSync(src, { 'recursive': true });
            const file = path.join(src, 'Exchange.ts');
            fs.writeFileSync(file, HEAD + '    ' + name + ' (container: any): [Dict, Dict[]] {\n' + producer + '    }\n' + CALLER.replace('NAME', name) + '}\n');
            const t: any = new Transpiler({ 'verbose': false, 'go': {} });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    };
    const FEES = '        const fees: Dict[] = [];\n';

    test('positive: a fresh map and an owned list read natively', () => {
        const out = print(FEES + '        fees.push (container);\n        return [ this.extend ({}, container), fees ];\n');
        expect(out).toContain('resultFee := resultFeeresultFeesVariable[0]');
        expect(out).toContain('resultFees := resultFeeresultFeesVariable[1]');
        expect(out).not.toContain('GetValue(resultFeeresultFeesVariable');
    });
    test('negative: a slot that can hold nil keeps the helper', () => {
        const out = print(FEES + '        return [ this.safeDict (container, \'fee\'), fees ];\n');
        expect(out).toContain('resultFee := GetValue(resultFeeresultFeesVariable, 0)');
        expect(out).toContain('resultFees := resultFeeresultFeesVariable[1]');
    });
    test('negative: a slot of unknown kind keeps the helper', () => {
        const out = print(FEES + '        return [ container, fees ];\n');
        expect(out).toContain('resultFee := GetValue(resultFeeresultFeesVariable, 0)');
    });
    test('negative: a rebound list slot keeps the helper', () => {
        const out = print('        let fees = this.safeDict (container, \'fees\');\n        fees = this.other (fees, container);\n        return [ this.extend ({}, container), fees ];\n');
        expect(out).toContain('resultFees := GetValue(resultFeeresultFeesVariable, 1)');
    });
    test('negative: another base pair method keeps the helper', () => {
        const out = print(FEES + '        return [ this.extend ({}, container), fees ];\n', 'otherFeeAndFees');
        expect(out).toContain('GetValue(resultFeeresultFeesVariable, 0)');
        expect(out).toContain('GetValue(resultFeeresultFeesVariable, 1)');
    });
});
