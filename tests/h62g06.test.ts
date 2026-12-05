import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a nil-defaulted dict parameter written only inside its own nil guard binds the typed GetArgMap local
describe ('h62g06: guarded store on a nil-defaulted dict parameter', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type NullableDict = Dict | undefined;\nexport type Str = string | undefined;\nclass BaseExchange {\n'
        + '    id: string = \'\';\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    uuid (): string { return \'\'; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h62g06-'));
        const cwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, NullableDict, Str } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n');
            process.chdir (dir);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const method = (store: string, key = 'const requestId: string = this.uuid ();') => '    unSub (topic: string, params: Dict = {}, subscription: NullableDict = undefined) {\n'
        + '        ' + key + '\n' + store + '        return this.id + topic + this.safeString (subscription, \'name\', \'\');\n    }\n';
    const GUARDED = '        if (subscription !== undefined) {\n            subscription[requestId] = requestId;\n        }\n';
    test ('a string key and value inside the nil guard store natively (fails on the base printer)', () => {
        const out = print (method (GUARDED));
        expect (out).toContain ('var subscription map[string]any = GetArgMap(optionalArgs, 1, nil)');
        expect (out).toContain ('subscription[requestId] = requestId');
        expect (out).not.toContain ('AddElementToObject(');
    });
    test ('negative: an unguarded store on the maybe-nil map keeps the box and the helper', () => {
        const out = print (method ('        subscription[requestId] = requestId;\n'));
        expect (out).toContain ('subscription := GetArg(optionalArgs, 1, nil)');
        expect (out).toContain ('AddElementToObject(subscription, requestId, requestId)');
    });
    test ('negative: a nullable key (missing key answer) keeps the helper', () => {
        const out = print (method (GUARDED, 'const requestId = this.safeString (params, \'id\');'));
        expect (out).toContain ('subscription := GetArg(optionalArgs, 1, nil)');
        expect (out).toContain ('AddElementToObject(subscription, requestId, requestId)');
    });
    test ('negative: a wrong-kind value (an untyped box) keeps the helper', () => {
        const out = print (method ('        if (subscription !== undefined) {\n            subscription[requestId] = this.keep (topic);\n        }\n'));
        expect (out).toContain ('subscription := GetArg(optionalArgs, 1, nil)');
        expect (out).toContain ('AddElementToObject(subscription, requestId, ');
    });
    test ('negative: a rebound parameter (mutation) keeps the helper', () => {
        const out = print (method ('        subscription = this.keep (params);\n' + GUARDED));
        expect (out).toContain ('AddElementToObject(subscription, requestId, requestId)');
    });
    test ('negative: a non-nullable string parameter is not retyped', () => {
        const out = print (method (GUARDED));
        expect (out).toContain ('UnSub(topic string, optionalArgs ...any)');
        expect (out).not.toContain ('topic *string');
    });
});
