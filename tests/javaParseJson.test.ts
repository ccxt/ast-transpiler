import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('Java JSON.parse native JsonHelper.deserialize emission', () => {
    const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'java-parsejson-'));
    afterAll (() => { fs.rmSync (tmp, { recursive: true, force: true }); });

    test ('emits io.github.ccxt.base.JsonHelper.deserialize for String, typeof-guarded Object, and base extendedStarknetSign, keeping Helpers.parseJson fallback for unguarded any', () => {
        const baseDir = path.join (tmp, 'ts', 'src', 'base');
        const srcDir = path.join (tmp, 'ts', 'src');
        fs.mkdirSync (baseDir, { recursive: true });
        fs.writeFileSync (path.join (baseDir, 'Exchange.ts'), `
export class Exchange {
    extendedStarknetSign (msgHash: any, pri: any): string { return ''; }
}
`);
        const file = path.join (srcDir, 'demo.ts');
        fs.writeFileSync (file, `
import { Exchange } from './base/Exchange.js';
export class Demo extends Exchange {
    run (raw: string, dyn: any, unguarded: any): any {
        const a = JSON.parse (raw);
        const b = JSON.parse (this.extendedStarknetSign ('h', 'p'));
        let c: any = dyn;
        if (typeof dyn === 'string') {
            c = JSON.parse (dyn);
        }
        const d = JSON.parse (unguarded);
        return [ a, b, c, d ];
    }
}
`);
        const t = new Transpiler ({ java: { useTypeScriptChecker: true } });
        const out = t.transpileJavaByPath (file).content;
        expect (out).toContain ('io.github.ccxt.base.JsonHelper.deserialize(raw)');
        expect (out).toContain ('io.github.ccxt.base.JsonHelper.deserialize(this.extendedStarknetSign("h", "p"))');
        expect (out).toContain ('io.github.ccxt.base.JsonHelper.deserialize((String) dyn)');
        expect (out).toContain ('Helpers.parseJson(unguarded)');
    });
});
