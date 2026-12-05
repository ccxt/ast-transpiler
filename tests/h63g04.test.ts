import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h63g04: tokenIdToSymbol joins the *string method family, a guarded read of it concatenates natively', () => {
    const BASE = 'export type Str = string | undefined;\nexport type Dict = { [key: string]: any };\n'
        + 'export class BaseExchange {\n    id: string = \'\';\n    options: Dict = {};\n    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
        + '    extend (a: any, b: any = undefined): any { return a; }\n}\nexport class Exchange extends BaseExchange {}\n';
    const print = (body: string): string => {
        const root = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g04-'));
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
    const producer = (name: string) => '    ' + name + ' (tokenId: Str): Str {\n'
        + '        if (tokenId === undefined) {\n            return undefined;\n        }\n'
        + '        return this.safeString (this.options, tokenId);\n    }\n';
    const caller = (name: string, guard = true) => '    handleIt (event: Dict) {\n        const tokenId = this.safeString (event, \'id\');\n'
        + '        const outcome = this.' + name + ' (tokenId);\n'
        + (guard ? '        if (outcome === undefined) {\n            return undefined;\n        }\n' : '')
        + '        return this.extend ({ \'hash\': \'trades::\' + outcome }, event);\n    }\n';
    test ('the method prints a *string return and a nil-guarded read concatenates natively', () => {
        const out = print (producer ('tokenIdToSymbol') + caller ('tokenIdToSymbol'));
        expect (out).toContain ('TokenIdToSymbol(tokenId *string) *string {');
        expect (out).toContain ('var outcome *string = this.TokenIdToSymbol(tokenId)');
        expect (out).toContain ('"hash": "trades::" + *outcome,');
        expect (out).not.toContain ('Add(');
    });
    test ('a method outside the family keeps its boxed return and the helper', () => {
        const out = print (producer ('tokenIdToLabel') + caller ('tokenIdToLabel'));
        expect (out).toContain ('TokenIdToLabel(tokenId *string) any {');
        expect (out).toContain ('var outcome any = this.TokenIdToLabel(tokenId)');
        expect (out).toContain ('Add("trades::", outcome)');
    });
    test ('a read with no nil guard is not dereferenced', () => {
        const out = print (producer ('tokenIdToSymbol') + caller ('tokenIdToSymbol', false));
        expect (out).toContain ('var outcome *string = this.TokenIdToSymbol(tokenId)');
        expect (out).toContain ('Add("trades::", outcome)');
        expect (out).not.toContain ('*outcome');
    });
    test ('the nil return of the method stays nil', () => {
        const out = print (producer ('tokenIdToSymbol') + caller ('tokenIdToSymbol'));
        expect (out).toContain ('if tokenId == nil {\n\t\treturn nil\n\t}');
        expect (out).toContain ('if outcome == nil {\n\t\treturn nil\n\t}');
    });
});
