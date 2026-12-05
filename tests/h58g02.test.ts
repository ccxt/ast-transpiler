import fs from 'fs';
import path from 'path';
import {
    Transpiler,
    installCcxtGoHooks,
    installCcxtGoLocalTypes,
    installCcxtGoIndexableTypes,
    installCcxtGoParamTypes,
    installCcxtGoDictParams,
} from '../src/transpiler';

const tmp = path.join (__dirname, 'files', 'tmp-h58g02-' + (process.env.JEST_WORKER_ID || '0'));

function emit (name: string, body: string): string {
    const root = path.join (tmp, name, 'ts', 'src');
    fs.mkdirSync (root, { recursive: true });
    const file = path.join (root, 'demo.ts');
    fs.writeFileSync (path.join (root, 'consts.ts'), 'const ROUND = 1;\nconst RATE = 1.5;\nexport { ROUND, RATE };\n');
    fs.writeFileSync (file, `
import { ROUND, RATE } from './consts';
type Str = string | undefined;
type Int = number | undefined;
class Precise {
    static stringDiv (a: Str, b: Str, precision = 18): Str { return undefined; }
    static stringMul (a: Str, b: Str): Str { return undefined; }
}
class Base {
    options: any = {};
    safeInteger (d: any, k: string, def: Int = undefined): Int { return undefined; }
    decimalToPrecision = (x: any, mode: number, digits: any): string => '';
    other (a: any, b: any, c: any): void {}
}
export class Demo extends Base {
${body}
}
`);
    const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
    const table = { decimalToPrecision: [ 1 ] };
    installCcxtGoLocalTypes (t.goTranspiler, table);
    installCcxtGoIndexableTypes (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler, {});
    installCcxtGoDictParams (t.goTranspiler);
    installCcxtGoHooks (t.goTranspiler, table);
    return t.transpileGoByPath (file).content;
}

describe ('h58g02: Go int slots of decimalToPrecision and Precise.stringDiv', () => {
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('a const safeInteger local defaulted by an integer constant derefs into an int64 slot', () => {
        const out = emit ('const-default', `
    run (fee: any, precision: any): string {
        const roundingMode = this.safeInteger (this.options, 'mode', ROUND);
        return this.decimalToPrecision (fee, roundingMode, precision);
    }`);
        expect (out).toContain ('var roundingMode *int64 = this.SafeInteger(this.Options, "mode", ROUND)');
        expect (out).toContain ('this.DecimalToPrecision(fee, *roundingMode, precision)');
        const direct = emit ('direct', `
    run (fee: any, precision: any): string {
        return this.decimalToPrecision (fee, ROUND, precision) + this.decimalToPrecision (fee, 1, precision);
    }`);
        expect (direct).toContain ('this.DecimalToPrecision(fee, ROUND, precision)');
        expect (direct).toContain ('this.DecimalToPrecision(fee, 1, precision)');
    });

    test ('no default, a fractional constant, a variable default and a rebindable local keep the pointer', () => {
        const none = emit ('no-default', `
    run (fee: any, precision: any): string {
        const roundingMode = this.safeInteger (this.options, 'mode');
        return this.decimalToPrecision (fee, roundingMode, precision);
    }`);
        expect (none).not.toContain ('*roundingMode,');
        const fractional = emit ('fractional', `
    run (fee: any, precision: any): string {
        const roundingMode = this.safeInteger (this.options, 'mode', RATE);
        return this.decimalToPrecision (fee, roundingMode, precision);
    }`);
        expect (fractional).not.toContain ('*roundingMode,');
        const variable = emit ('variable', `
    run (fee: any, precision: any, fallback: Int): string {
        const roundingMode = this.safeInteger (this.options, 'mode', fallback);
        return this.decimalToPrecision (fee, roundingMode, precision);
    }`);
        expect (variable).not.toContain ('*roundingMode,');
        const rebound = emit ('rebound', `
    run (fee: any, precision: any): string {
        let roundingMode = this.safeInteger (this.options, 'mode', ROUND);
        roundingMode = this.safeInteger (this.options, 'other');
        return this.decimalToPrecision (fee, roundingMode, precision);
    }`);
        expect (rebound).not.toContain ('*roundingMode,');
    });

    test ('a negative literal in the precision slot of Precise.stringDiv prints as the constant', () => {
        const out = emit ('div', `
    run (a: Str, b: Str): Str {
        return Precise.stringDiv (a, b, -1);
    }`);
        expect (out).toContain ('StringDiv(a, b, -1)');
        expect (out).not.toContain ('OpNeg(1)');
    });

    test ('a negative literal in any other slot or callee keeps OpNeg', () => {
        const out = emit ('other', `
    run (a: Str, b: Str): void {
        this.other (a, b, -1);
        this.other (-2, b, a);
    }`);
        expect (out).toContain ('this.Other(a, b, OpNeg(1))');
        expect (out).toContain ('this.Other(OpNeg(2), b, a)');
    });
});
