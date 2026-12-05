import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (files: { [name: string]: string }, entry: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g13-'));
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

const BASE = 'type Dict = {[key: string]: any};\ntype Dictionary<T> = {[key: string]: T};\ninterface Account { id: string; type: string; info: Dict }\ninterface MarketInterface { id: string; symbol: string; info: Dict }\n'
    + 'export default class BaseExchange {\n    accounts: Account[] = [];\n    others: Account[] = [];\n    markets_by_id: Dictionary<any> = undefined;\n    options: Dict = {};\n    urls: Dict = {};\n'
    + '    safeValue (a, b, c?): any { return undefined; }\n    safeString (a, b, c?): string { return undefined; }\n    safeList (a, b, c?): any { return undefined; }\n    other (a): any { return a; }\n}\n';
const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ntype List = any[];\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n    publicGetList (params?: {}): Promise<List>;\n}\n'
    + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
const print = (body: string): string => emit ({ 'base/Exchange.ts': BASE, 'abstract/ex.ts': ABSTRACT,
    'ex.ts': 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\ninterface MarketInterface { id: string; symbol: string; info: Dict }\nexport class ex extends Exchange {\n' + body + '}\n' }, 'ex.ts');

describe ('h63g13: this.accounts[i] inside its own bounded loop', () => {
    const loop = (head: string, pre: string) => '    m (code: string) {\n        let found: string = \'\';\n        ' + head + ' {\n' + pre
        + '            const account = this.accounts[i];\n            if (this.safeString (account, \'type\') === \'spot\') {\n                found = this.safeString (account, \'id\', \'\');\n            }\n        }\n        return found;\n    }\n';
    const HEAD = 'for (let i = 0; i < this.accounts.length; i++)';
    test ('the element is read comma-ok (fails on the base printer)', () => {
        const out = print (loop (HEAD, ''));
        expect (out).toContain ('var account, _ = this.Accounts[i].(map[string]any)');
        expect (out).not.toContain ('MapTyped(');
    });
    test ('negative: a loop bounded by another list keeps the wrap', () => {
        const out = print (loop ('for (let i = 0; i < this.others.length; i++)', ''));
        expect (out).not.toContain ('this.Accounts[i].(map[string]any)');
    });
    test ('negative: a statement before the read keeps the wrap', () => {
        const out = print (loop (HEAD, '            this.other (i);\n'));
        expect (out).not.toContain ('this.Accounts[i].(map[string]any)');
    });
    test ('negative: a loop that does not start at zero keeps the wrap', () => {
        const out = print (loop ('for (let i = 1; i < this.accounts.length; i++)', ''));
        expect (out).not.toContain ('this.Accounts[i].(map[string]any)');
    });
});

describe ('h63g13: a markets_by_id row', () => {
    const body = (table: string) => '    m (code: string) {\n        let n = 0;\n        const id = code + \'-X\';\n        if ((this.markets_by_id !== undefined) && (id in this.markets_by_id)) {\n'
        + '            const markets: MarketInterface[] = ' + table + '[id];\n            n = markets.length;\n        }\n        return n;\n    }\n';
    test ('the row list is read comma-ok (fails on the base printer)', () => {
        const out = print (body ('this.markets_by_id'));
        expect (out).toContain ('var markets, _ = this.Markets_by_id[id].([]any)');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('negative: another any table keeps its form', () => {
        const out = print (body ('this.options'));
        expect (out).not.toContain ('.([]any)');
    });
});

describe ('h63g13: Array.isArray on a []any endpoint local, safeList of it in the other arm', () => {
    const TYPES = 'export type Dict = { [key: string]: any };\nexport type List = any[];\n';
    const LBASE = "import { Dict, List } from './types.js';\n"
        + 'export class Exchange {\n    request (path: string, api: string[], method: string, params: Dict = {}): Promise<any> {\n        return undefined;\n    }\n'
        + '    safeList (o: any, k: any, d: List = undefined): List {\n        return o;\n    }\n}\n';
    const LABSTRACT = "import { Dict, List } from '../base/types.js';\nimport { Exchange as _Exchange } from '../base/Exchange.js';\nabstract class Exchange extends _Exchange {\n"
        + '    publicGetL (params = {}): Promise<List> {\n        return this.request ("l", [ "public" ], "GET", params);\n    }\n}\nexport default Exchange;\n';
    const API = 'package ccxt\n\nfunc (this *Ex) PublicGetL(args ...any) <-chan EndpointResult[[]any] {\n\treturn nil\n}\n';
    const body = (other: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g13l-'));
        try {
            const src = path.join (dir, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'types.ts'), TYPES);
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), LBASE);
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), LABSTRACT);
            fs.writeFileSync (path.join (src, 'ex.ts'), "import Exchange from './abstract/ex.js';\nimport { Dict } from './base/types.js';\nexport default class ex extends Exchange {\n"
                + '    async m (a: Dict) {\n        const response = await this.publicGetL (a);\n        const rows: Dict[] = Array.isArray (response) ? response : ' + other + ';\n        return rows.length;\n    }\n}\n');
            fs.writeFileSync (path.join (dir, 'go', 'v4', 'ex_api.go'), API);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async', 'asyncSuffixExemptPaths': [ '(^|/)ts/src/abstract/' ] } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    test ('the nil arm is the empty default (fails on the base printer)', () => {
        const out = body ('this.safeList (response, "data", [])');
        expect (out).toContain ('if response != nil {');
        expect (out).toContain ('rows = response\n');
        expect (out).toContain ('rows = []any{}');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('negative: a safeList of another receiver keeps its read', () => {
        const out = body ('this.safeList (a, "data", [])');
        expect (out).toContain ('this.SafeList(a, "data", []any{})');
        expect (out).not.toContain ('rows = []any{}');
    });
});

describe ('h63g13: a literal section of the base urls map', () => {
    const body = (read: string) => '    m () {\n        const urls = ' + read + ' as Dict;\n        return this.safeString (urls, \'ws\', \'\');\n    }\n';
    test ('the section is read comma-ok', () => {
        const out = print (body ('this.urls[\'api\']'));
        expect (out).toContain ('this.Urls["api"].(map[string]any)');
        expect (out).not.toContain ('MapTyped(');
    });
    test ('negative: a section of another map is not read as a urls section', () => {
        const out = print (body ('this.options[\'api\']'));
        expect (out).not.toContain ('this.Urls[');
    });
});

describe ('h63g13: a list-guarded copy of a map local', () => {
    const body = (decl: string) => '    m (a: Dict) {\n' + decl + '        let rows: Dict[] = [];\n        if (Array.isArray (response)) {\n            rows = response;\n        }\n        return rows.length;\n    }\n';
    test ('a map[string]any operand writes the nil slice ArrayTyped answered (fails on the base printer)', () => {
        const out = print (body ('        const response: Dict = { \'k\': a };\n'));
        expect (out).toContain ('rows = nil');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('negative: an any operand is never written as nil', () => {
        const out = print (body ('        const response = this.other (a);\n'));
        expect (out).not.toContain ('rows = nil');
    });
});
