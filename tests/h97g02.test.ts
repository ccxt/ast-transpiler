import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a `*string` local read from a key of a pointer-free market / ticker row is a comma-ok string read
describe ('h97g02: string field of a plain row local', () => {
    const PRELUDE = 'type Dict = { [key: string]: any };\ntype Str = string | undefined;\ninterface Row { symbol: string; [key: string]: any }\nexport class Exchange {\n    tickers: Dict = {};\n'
        + '    safeMarket (id: Str = undefined): Row { return { \'symbol\': \'a\' }; }\n    safeTicker (t: Dict): Row { return { \'symbol\': \'a\' }; }\n    parseTicker (t: Dict): Row { return { \'symbol\': \'a\' }; }\n'
        + '    other (id: Str): Row { return { \'symbol\': \'a\' }; }\n    findTimeframe (s: Str): Str { return s; }\n'
        + '    parseWsTicker (t: Dict): Row {\n        return this.safeTicker (t);\n    }\n'
        + '    parseWsRow (t: Dict): Row {\n        return { \'symbol\': \'a\', \'x\': this.findTimeframe (\'a\') };\n    }\n';
    const run = (members: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h97g02-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (src, { recursive: true });
            const file = path.join (src, 'x.ts');
            fs.writeFileSync (file, PRELUDE + members + '}\n');
            const inst: any = new Transpiler ({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 } } });
            installCcxtGoHooks (inst.goTranspiler);
            return inst.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };
    const handler = (binder: string, extra = '') => '    handleRow (message: Dict) {\n        const marketId: Str = this.findTimeframe (\'x\');\n'
        + '        ' + binder + '\n' + extra + '        const symbol = market[\'symbol\'];\n        const tf = this.findTimeframe (symbol);\n'
        + '        if (symbol !== undefined) {\n            this.tickers[symbol] = tf;\n        }\n    }\n';
    const NATIVE = '\tvar symbol *string = nil\n\tif s, ok := market["symbol"].(string); ok {\n\t\tsymbol = &s\n\t}\n';
    test ('a safeMarket row field is read by a comma-ok string test', () => {
        const out = run (handler ('const market = this.safeMarket (marketId);'));
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('SafeStringPtr(market');
    });
    test ('a ticker row, direct or through a same-class method returning one', () => {
        expect (run (handler ('const market = this.parseTicker (message);'))).toContain (NATIVE);
        expect (run (handler ('const market = this.parseWsTicker (message);'))).toContain (NATIVE);
    });
    test ('a row of any other producer keeps the wrap (it may hold a *string)', () => {
        expect (run (handler ('const market = this.other (marketId);'))).not.toContain ('.(string); ok');
        expect (run (handler ('const market = this.parseWsRow (message);'))).not.toContain ('.(string); ok');
    });
    test ('a missing key or a nil row answers nil: the read stays guarded by the comma-ok form only', () => {
        const out = run (handler ('const market = this.safeMarket ();'));
        expect (out).toContain ('var symbol *string = nil\n');
        expect (out).not.toContain ('*market["symbol"]');
    });
    test ('a rebound or element-written row keeps the wrap', () => {
        expect (run (handler ('let market = this.safeMarket (marketId);', '        market = this.other (marketId);\n'))).not.toContain ('.(string); ok');
        expect (run (handler ('const market = this.safeMarket (marketId);', '        market[\'symbol\'] = marketId;\n'))).not.toContain ('.(string); ok');
    });
});

// a `const a = this.walletAddress` local returned in a `*string` pair slot is the field's address
describe ('h97g02: a const alias of a Go string field into a *string pair slot', () => {
    const TYPES = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\n';
    const BASE = "import { Dict, Str } from './types.js';\nexport class Exchange {\n    walletAddress: Str = undefined;\n    extraAddress: Str = undefined;\n}\n";
    const pair = (name: string, body: string[]) => '    ' + name + ' (m: string, params: Dict): [Str, Dict] {\n' + body.map ((l) => '        ' + l + '\n').join ('') + '    }\n';
    const tail = [ 'if (a !== undefined) {', '    return [ a, params ];', '}', 'return [ undefined, params ];' ];
    const VENUE = "import { Exchange } from './base/Exchange.js';\nimport { Dict, Str } from './base/types.js';\nexport default class ex extends Exchange {\n"
        + pair ('alias', [ 'const a = this.walletAddress;' ].concat (tail))
        + pair ('other', [ 'const a = this.extraAddress;' ].concat (tail))
        + pair ('written', [ 'const a = this.walletAddress;', "this.walletAddress = 'x';" ].concat (tail))
        + pair ('rebound', [ 'let a = this.walletAddress;', 'a = this.extraAddress;' ].concat (tail))
        + '    caller (params: Dict = {}) {\n'
        + "        const [ a, p1 ] = this.alias ('x', params);\n        const [ b, p2 ] = this.other ('x', p1);\n"
        + "        const [ c, p3 ] = this.written ('x', p2);\n        const [ d, p4 ] = this.rebound ('x', p3);\n"
        + '        return [ a, b, c, d, p4 ];\n    }\n}\n';
    let out = '';
    const fn = (name: string) => {
        const start = out.search (new RegExp ('func \\(this \\*ex\\) ' + name + '\\('));
        const next = out.indexOf ('\nfunc ', start + 1);
        return out.slice (start, (next < 0) ? out.length : next);
    };
    beforeAll (() => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h97g02b-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (tmp, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'types.ts'), TYPES);
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'ex.ts'), VENUE);
            const cwd = process.cwd ();
            process.chdir (tmp);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async' } });
            installCcxtGoHooks (t.goTranspiler);
            try {
                out = t.transpileGoByPath (path.join (src, 'ex.ts')).content;
            } finally {
                process.chdir (cwd);
            }
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    });
    test ('positive: the alias of walletAddress is returned as the field address', () => {
        expect (fn ('Alias')).toContain ('return &this.WalletAddress, ');
        expect (fn ('Alias')).not.toContain ('SafeStringPtr(a)');
    });
    test ('negative: a field Go does not declare string keeps its form', () => {
        expect (fn ('Other')).not.toContain ('&this.');
    });
    test ('negative: a function writing the field, or a rebound local, keeps its form', () => {
        expect (fn ('Written')).not.toContain ('&this.');
        expect (fn ('Rebound')).not.toContain ('&this.');
    });
});
