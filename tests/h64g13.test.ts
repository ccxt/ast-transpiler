import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (source: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g13-'));
    const cwd = process.cwd ();
    try {
        const file = path.join (dir, 'ts', 'src', 'base', 'Exchange.ts');
        fs.mkdirSync (path.dirname (file), { 'recursive': true });
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        fs.writeFileSync (file, source);
        process.chdir (dir);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (file).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

// safeNetwork (network: Dict) takes the map as is, so `network['info']` is the map read
describe ('h64g13: safeNetwork dictionary parameter', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\n'
        + 'export default class Exchange {\n    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n';
    const print = (body: string): string => emit (HEAD + body + '}\n');
    const BODY = ' {\n        return {\n            \'info\': network[\'info\'],\n            \'id\': this.safeString (network, \'id\'),\n        };\n    }\n';
    test ('the tabled parameter prints a map and reads its key natively (fails on the base printer)', () => {
        const out = print ('    safeNetwork (network: Dict)' + BODY);
        expect (out).toContain ('SafeNetwork(network map[string]any)');
        expect (out).toContain ('network["info"]');
        expect (out).not.toContain ('GetValue(network');
    });
    test ('a missing key and a nil map read nil from the native index: no guard and no helper is printed', () => {
        const out = print ('    safeNetwork (network: Dict)' + BODY);
        expect (out).not.toContain ('func() any');
        expect (out).not.toContain ('.(map[string]any)["info"]');
    });
    test ('negative: an untabled method keeps the boxed parameter and the helper', () => {
        const out = print ('    otherNetwork (network: Dict)' + BODY);
        expect (out).toContain ('OtherNetwork(network any)');
        expect (out).toContain ('GetValue(network, "info")');
    });
    test ('negative: a body that rebinds the parameter to another kind keeps the box', () => {
        const out = print ('    safeNetwork (network: Dict) {\n        network = this.safeString (network, \'id\');\n        return network;\n    }\n');
        expect (out).toContain ('SafeNetwork(network any)');
    });
    test ('negative: a write into the parameter is not turned into a read', () => {
        const out = print ('    safeNetwork (network: Dict) {\n        network[\'info\'] = 1;\n        return network;\n    }\n');
        expect (out).not.toContain ('GetValue(network');
    });
});
