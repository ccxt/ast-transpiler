import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h64g02: guarded last_http_response and the safeCurrencyCode virtual dispatch concatenate natively', () => {
    const BASE = 'export type Str = string | undefined;\nexport type Dict = { [key: string]: any };\n'
        + 'export class BaseExchange {\n    id: string = \'\';\n    other: Str = undefined;\n    last_http_response: Str = undefined;\n    options: Dict = {};\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
        + '    safeCurrencyCode (currencyId: Str, currency: any = undefined): Str { return currencyId; }\n'
        + '    safeOtherCode (currencyId: Str, currency: any = undefined): Str { return currencyId; }\n}\nexport class Exchange extends BaseExchange {}\n';
    const print = (body: string, wrap: string[] = []): string => {
        const root = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g02-'));
        const src = path.join (root, 'ts', 'src');
        fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
        fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (src, 'ex.ts'), 'import { Exchange, Str, Dict } from \'./base/Exchange\';\nexport class ex extends Exchange {\n' + body + '}\n');
        const cwd = process.cwd ();
        try {
            process.chdir (root);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'wrapCallMethods': wrap } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath ('ts/src/ex.ts').content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    const response = (guard: string) => '    explain (): string {\n'
        + (guard === '' ? '' : '        if (' + guard + ') {\n            return this.id + \' error \' + this.last_http_response;\n        }\n')
        + (guard === '' ? '        return this.id + \' error \' + this.last_http_response;\n' : '        return \'\';\n') + '    }\n';
    const market = (method: string, guard = true) => '    build (baseId: Str, quoteId: Str): Dict {\n        const result: Dict = {};\n'
        + '        const base = this.' + method + ' (baseId);\n        const quote = this.' + method + ' (quoteId);\n'
        + (guard ? '        if ((base !== undefined) && (quote !== undefined)) {\n            result[\'symbol\'] = base + \'/\' + quote;\n        }\n' : '        result[\'symbol\'] = base + \'/\' + quote;\n')
        + '        return result;\n    }\n';
    test ('a nil-guarded last_http_response read is dereferenced in a concat', () => {
        const out = print (response ('this.last_http_response !== undefined'));
        expect (out).toContain ('return this.Id + " error " + *this.GetLast_http_response()');
        expect (out).not.toContain ('Add(');
    });
    test ('an unguarded last_http_response read keeps the helper', () => {
        const out = print (response (''));
        expect (out).toContain ('Add(this.Id+" error ", this.GetLast_http_response())');
        expect (out).not.toContain ('*this.GetLast_http_response()');
    });
    test ('a guard of another field does not prove last_http_response', () => {
        const out = print (response ('this.other !== undefined'));
        expect (out).toContain ('Add(this.Id+" error ", this.GetLast_http_response())');
        expect (out).not.toContain ('*this.GetLast_http_response()');
    });
    test ('the safeCurrencyCode virtual dispatch types its local *string and a guarded concat is native', () => {
        const out = print (market ('safeCurrencyCode'), [ 'safeCurrencyCode', 'safeOtherCode' ]);
        expect (out).toContain ('var base *string = <-this.callInternal("safeCurrencyCode", baseId)');
        expect (out).toContain ('var quote *string = <-this.callInternal("safeCurrencyCode", quoteId)');
        expect (out).toContain ('result["symbol"] = *base + "/" + *quote');
        expect (out).not.toContain ('Add(');
    });
    test ('a virtual dispatch outside the list keeps its boxed local and the helper', () => {
        const out = print (market ('safeOtherCode'), [ 'safeCurrencyCode', 'safeOtherCode' ]);
        expect (out).toContain ('var base any = <-this.callInternal("safeOtherCode", baseId)');
        expect (out).toContain ('Add(Add(base, "/"), quote)');
    });
    test ('an unguarded read of the typed dispatch local is not dereferenced', () => {
        const out = print (market ('safeCurrencyCode', false), [ 'safeCurrencyCode', 'safeOtherCode' ]);
        expect (out).toContain ('var base *string = <-this.callInternal("safeCurrencyCode", baseId)');
        expect (out).toContain ('Add(Add(base, "/"), quote)');
        expect (out).not.toContain ('*base');
    });
});
