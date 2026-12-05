import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (files: { [name: string]: string }, entry: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g04-'));
    const cwd = process.cwd ();
    try {
        for (const name of Object.keys (files)) {
            const file = path.join (dir, 'ts', 'src', name);
            fs.mkdirSync (path.dirname (file), { 'recursive': true });
            fs.writeFileSync (file, files[name]);
        }
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        process.chdir (dir);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (path.join (dir, 'ts', 'src', entry)).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

// a ws `Dict` receive keyed through a const `safeString (x, 'symbol')` local is the typed map, like `d[x['symbol']] = x`
describe ('h64g04: ws keyed structure receive through a symbol local', () => {
    const BASE = 'export type Dict = { [key: string]: any };\nexport type Tickers = { [key: string]: any };\nexport type Str = string | undefined;\n'
        + 'export default class Exchange {\n    newUpdates: boolean = true;\n    tickers: Dict = {};\n'
        + '    safeString (o: any, k: any, d: any = undefined): Str { return o[k]; }\n'
        + '    other (o: any): any { return o; }\n'
        + '    async watchMultiple (url: any, hashes: any): Promise<any> { return undefined; }\n}\n';
    const print = (body: string, annotation = ': Dict'): string => emit ({ 'base/Exchange.ts': BASE,
        'pro/venue.ts': 'import Exchange from \'../base/Exchange.js\';\nimport type { Dict, Tickers, Str } from \'../base/Exchange.js\';\n'
            + 'export default class venue extends Exchange {\n    async watchTickers (url: string, hashes: string[]): Promise<Tickers> {\n'
            + '        const ticker' + annotation + ' = await this.watchMultiple (url, hashes);\n        if (this.newUpdates) {\n            const result: Dict = {};\n'
            + body + '            return result;\n        }\n        return this.tickers;\n    }\n}\n' }, 'pro/venue.ts');
    const TYPED = 'var ticker map[string]any = MapTyped(PanicOnError((<-this.WatchMultiple(url, hashes))))';
    const BOXED = 'ticker := (<-this.WatchMultiple(url, hashes))';
    const GUARDED = '            const tickerSymbol = this.safeString (ticker, \'symbol\');\n            if (tickerSymbol !== undefined) {\n'
        + '                result[tickerSymbol] = ticker;\n            }\n';
    test ('the guarded symbol local keeps the typed receive and stores natively (fails on the base printer)', () => {
        const out = print (GUARDED);
        expect (out).toContain (TYPED);
        expect (out).toContain ('result[*tickerSymbol] = ticker');
        expect (out).not.toContain ('AddElementToObject(');
    });
    test ('the element-keyed store stays the typed receive', () => {
        const out = print ('            result[ticker[\'symbol\']] = ticker;\n');
        expect (out).toContain (TYPED);
    });
    test ('kept boxed: a local the source does not declare Dict', () => {
        const out = print (GUARDED, '');
        expect (out).toContain (BOXED);
        expect (out).not.toContain (TYPED);
    });
    test ('kept boxed: a key read from another field', () => {
        const out = print (GUARDED.replace ('\'symbol\'', '\'id\''));
        expect (out).toContain (BOXED);
        expect (out).not.toContain (TYPED);
    });
    test ('kept boxed: a rebindable key local', () => {
        const out = print (GUARDED.replace ('const tickerSymbol', 'let tickerSymbol'));
        expect (out).toContain (BOXED);
        expect (out).not.toContain (TYPED);
    });
    test ('kept boxed: the key is read from another value', () => {
        const out = print (GUARDED.replace ('this.safeString (ticker, ', 'this.safeString (this.tickers, '));
        expect (out).toContain (BOXED);
        expect (out).not.toContain (TYPED);
    });
    test ('kept boxed: the received value escapes into a call', () => {
        const out = print (GUARDED + '            this.other (ticker);\n');
        expect (out).toContain (BOXED);
        expect (out).not.toContain (TYPED);
    });
    test ('kept boxed: the received value is written into', () => {
        const out = print (GUARDED + '            ticker[\'seen\'] = true;\n');
        expect (out).toContain (BOXED);
        expect (out).not.toContain (TYPED);
    });
});
