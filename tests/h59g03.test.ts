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

const tmp = path.join (__dirname, 'files', 'tmp-h59g03-' + (process.env.JEST_WORKER_ID || '0'));

function emit (name: string, body: string, table: any = { yymmdd: [ 0 ] }): string {
    const root = path.join (tmp, name, 'ts', 'src');
    fs.mkdirSync (root, { recursive: true });
    const file = path.join (root, 'demo.ts');
    fs.writeFileSync (file, `
type Int = number | undefined;
class Base {
    milliseconds (): number { return 0; }
    safeInteger (d: any, k: string, def: Int = undefined): Int { return undefined; }
    yymmdd = (ts: any, infix: string = ''): string => '';
    other = (ts: any, infix: string = ''): string => '';
}
export class Demo extends Base {
${body}
}
`);
    const t = new Transpiler ({ go: { useTypeScriptChecker: true, unifiedNullableInt64Params: table } });
    installCcxtGoLocalTypes (t.goTranspiler, {});
    installCcxtGoIndexableTypes (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler, {});
    installCcxtGoDictParams (t.goTranspiler);
    installCcxtGoHooks (t.goTranspiler, {});
    return t.transpileGoByPath (file).content;
}

describe ('h59g03: Go nullable int64 slots of hand-written base methods', () => {
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('an int64 local passes its address into a tabled *int64 slot', () => {
        const body = `
    run (): string {
        const now = this.milliseconds ();
        return this.yymmdd (now, '-');
    }`;
        const out = emit ('local', body);
        expect (out).toContain ('var now int64 = this.Milliseconds()');
        expect (out).toContain ('this.Yymmdd(&now, "-")');
        // without the table row the argument is untouched
        expect (emit ('local-untabled', body, {})).toContain ('this.Yymmdd(now, "-")');
    });

    test ('a nullable *int64 local is passed as is: nil stays nil', () => {
        const out = emit ('pointer', `
    run (row: any): string {
        const expiry = this.safeInteger (row, 'expiry');
        return this.yymmdd (expiry);
    }`);
        expect (out).toContain ('var expiry *int64 = this.SafeInteger(row, "expiry")');
        expect (out).toContain ('this.Yymmdd(expiry)');
        expect (out).not.toContain ('&expiry');
    });

    test ('expressions, untyped values and other slots or methods are not addressed', () => {
        const out = emit ('negative', `
    run (row: any, boxed: any): string {
        const now = this.milliseconds ();
        const a = this.yymmdd (this.milliseconds ());
        const b = this.yymmdd (boxed);
        const c = this.other (now, '-');
        const d = this.yymmdd (row['expiry']);
        return a + b + c + d;
    }`);
        expect (out).toContain ('this.Yymmdd(this.Milliseconds())');
        expect (out).toContain ('this.Yymmdd(boxed)');
        expect (out).toContain ('this.Other(now, "-")');
        expect (out).toContain ('this.Yymmdd(GetValue(row, "expiry"))');
        expect (out).not.toContain ('(&');
    });
});
