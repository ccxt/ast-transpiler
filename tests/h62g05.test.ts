import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h62g05: slot 0 of a venue triple the method returns from a string local binds a string', () => {
    const BASE = 'export type Str = string | undefined;\nexport type Dict = { [key: string]: any };\n'
        + 'export class BaseExchange {\n    id: string = \'\';\n    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
        + '    extend (a: any, b: any = undefined): any { return a; }\n}\nexport class Exchange extends BaseExchange {}\n';
    const print = (body: string): string => {
        const root = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h62g05-'));
        const src = path.join (root, 'ts', 'src');
        fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
        fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (src, 'ex.ts'), 'import { Exchange, Str, Dict } from \'./base/Exchange\';\nexport class ex extends Exchange {\n' + body + '}\n');
        const cwd = process.cwd ();
        try {
            process.chdir (root);
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath ('ts/src/ex.ts').content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    const producer = (slot0: string, local: string, first = 'type') => '    resolveIt (name: string, params: Dict = {}): [' + slot0 + ', Str, Dict] {\n'
        + '        ' + local + '\n        if (name === \'x\') {\n            type = \'linear\';\n        }\n'
        + '        const sub = this.safeString (params, \'sub\');\n        return [ ' + first + ', sub, params ];\n    }\n';
    const CALLER = '    watchIt (params: Dict = {}) {\n        const [ type, subType, rest ] = this.resolveIt (\'a\', params);\n'
        + '        const hash = type + \':balance\';\n        return this.extend ({ \'hash\': hash, \'subType\': subType }, rest);\n    }\n';
    test ('a string local returned in slot 0 is read as its string, the concat is native', () => {
        const out = print (producer ('string', 'let type: string = \'spot\';') + CALLER);
        expect (out).toContain ('typeVarPtr, subType, rest := this.ResolveIt("a", params)');
        expect (out).toContain ('var typeVar string = *typeVarPtr');
        expect (out).toContain ('var hash string = typeVar + ":balance"');
        expect (out).not.toContain ('Add(');
    });
    test ('a nilable slot 0 keeps the value-or-nil box', () => {
        const out = print (producer ('Str', 'let type: Str = \'spot\';') + CALLER);
        expect (out).not.toContain ('var typeVar string = *');
        expect (out).toContain ('if typeVar != nil {');
    });
    test ('a slot 0 that may be absent (nil-declared local) keeps the box', () => {
        const out = print (producer ('string', 'let type: string = undefined;') + CALLER);
        expect (out).not.toContain ('var typeVar string = *');
    });
    test ('a slot 0 returned from something other than a string local keeps the box', () => {
        const out = print (producer ('string', 'let type: string = \'spot\';', 'this.safeString (params, \'type\')') + CALLER);
        expect (out).not.toContain ('var typeVar string = *');
    });
    const assigned = (use: string) => '    watchIt (params: Dict = {}) {\n        let type: Str = undefined;\n        let subType: Str = undefined;\n        let rest = undefined;\n'
        + '        [ type, subType, rest ] = this.resolveIt (\'a\', params);\n' + use + '        return this.extend ({ \'hash\': type + \':positions\', \'subType\': subType }, rest);\n    }\n';
    test ('an assignment into a nil-declared local every read of which follows the write stores the string', () => {
        const out = print (producer ('string', 'let type: string = \'spot\';') + assigned ('        if (type === \'spot\') {\n            type = \'linear\';\n        }\n'));
        expect (out).toContain ('var typeVar string\n');
        expect (out).toContain ('typeVar = *typeVarPtr');
        expect (out).toContain ('typeVar + ":positions"');
        expect (out).not.toContain ('Add(');
    });
    test ('an assigned local that is nil-tested, or assigned from a nilable slot 0, keeps the value-or-nil box', () => {
        const tested = print (producer ('string', 'let type: string = \'spot\';') + assigned ('        if (type === undefined) {\n            return rest;\n        }\n'));
        expect (tested).not.toContain ('var typeVar string\n');
        expect (tested).toContain ('if typeVarPtr != nil {');
        const nilable = print (producer ('Str', 'let type: Str = \'spot\';') + assigned (''));
        expect (nilable).not.toContain ('var typeVar string\n');
        expect (nilable).toContain ('if typeVarPtr != nil {');
    });
    test ('the required string parameter of the producer stays a plain string', () => {
        const out = print (producer ('string', 'let type: string = \'spot\';') + CALLER);
        expect (out).toContain ('ResolveIt(name string, optionalArgs ...interface{}) (*string, *string, map[string]interface{})'.replace (/interface\{\}/g, 'any'));
    });
});
