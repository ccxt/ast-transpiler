import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h142g02: sync virtual callInternal dispatches omit PanicOnError', () => {
    const BASE = 'export type Dict = { [key: string]: any };\n'
        + 'export class BaseExchange {\n'
        + '    parseOrder (order: any, market: any = undefined): Dict { return {}; }\n'
        + '    parseWsTrade (trade: any, market: any = undefined): Dict { return {}; }\n'
        + '    async fetchAccounts (params: Dict = {}): Promise<any[]> { return []; }\n'
        + '}\nexport class Exchange extends BaseExchange {}\n';
    const print = (body: string, wrap: string[] = [], syncWrap: string[] = []): string => {
        const root = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h142g02-'));
        const src = path.join (root, 'ts', 'src');
        fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
        fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (src, 'ex.ts'), 'import { Exchange, Dict } from \'./base/Exchange\';\nexport class ex extends Exchange {\n' + body + '}\n');
        const cwd = process.cwd ();
        try {
            process.chdir (root);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'wrapCallMethods': wrap, 'syncWrapCallMethods': syncWrap } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath ('ts/src/ex.ts').content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    test ('sync virtual declaration and assignment omit PanicOnError', () => {
        const body = '    run (item: any, market: any): any {\n'
            + '        const parsed = this.parseOrder (item, market);\n'
            + '        let trade: any = undefined;\n'
            + '        trade = this.parseWsTrade (item, market);\n'
            + '        return trade;\n'
            + '    }\n';
        const out = print (body, [ 'parseOrder', 'parseWsTrade', 'fetchAccounts' ], [ 'parseOrder', 'parseWsTrade' ]);
        expect (out).toContain ('<-this.callInternal("parseOrder", item, market)');
        expect (out).toContain ('<-this.callInternal("parseWsTrade", item, market)');
        expect (out).not.toContain ('PanicOnError(parsed)');
        expect (out).not.toContain ('PanicOnError(trade)');
    });
    test ('async virtual dispatch still emits PanicOnError for goErrValuePass', () => {
        const body = '    async load (params: Dict = {}): Promise<any> {\n'
            + '        const accounts = await this.fetchAccounts (params);\n'
            + '        return accounts;\n'
            + '    }\n';
        const out = print (body, [ 'parseOrder', 'fetchAccounts' ], [ 'parseOrder' ]);
        expect (out).toContain ('<-this.callInternal("fetchAccounts", params)');
        expect (out).toContain ('PanicOnError(accounts)');
    });
    test ('unlisted wrapCallMethods keep default PanicOnError behavior', () => {
        const body = '    run (item: any, market: any): any {\n'
            + '        const parsed = this.parseOrder (item, market);\n'
            + '        return parsed;\n'
            + '    }\n';
        const out = print (body, [ 'parseOrder' ], []);
        expect (out).toContain ('PanicOnError(parsed)');
    });
});
