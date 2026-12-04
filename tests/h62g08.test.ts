import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `.length` on an ohlcv cache local read out of the ws book: native only where the local is proven a constructed cache
describe ('h62g08 ohlcv cache local length', () => {
    const HEAD = 'type Dict = { [key: string]: any };\ntype Str = string | undefined;\n'
        + 'class ArrayCacheByTimestamp { constructor (limit: any) {} append (x: any) {} }\n'
        + 'class BaseExchange {\n'
        + '    ohlcvs: { [key: string]: { [key: string]: ArrayCacheByTimestamp } } = {};\n'
        + '    options: Dict = {};\n'
        + '    safeString (d: any, k: any, def: any = undefined): Str { return d; }\n'
        + '    safeValue (d: any, k: any, def: any = undefined): any { return d; }\n'
        + '    safeDict (d: any, k: any, def: any = undefined): Dict { return d; }\n'
        + '    safeInteger (d: any, k: any, def: any = undefined): any { return d; }\n';
    const print = (body: string, signature = 'handle (message: Dict)'): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h62g08-'));
        try {
            const dir = path.join (tmp, 'ts', 'src', 'pro');
            fs.mkdirSync (dir, { 'recursive': true });
            const file = path.join (dir, 'venue.ts');
            fs.writeFileSync (file, HEAD + '    ' + signature + ' {\n' + body + '\n    }\n}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const KEYS = "const symbol = this.safeString (message, 's', '');\nconst timeframe = this.safeString (message, 't', '');\n";
    const READ = 'let stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);\n';
    const FILL = 'if (stored === undefined) {\n    stored = new ArrayCacheByTimestamp (10);\n    this.ohlcvs[symbol][timeframe] = stored;\n}\n';
    const USE = 'const length = stored.length;\nconst previous = this.safeValue (stored, length - 1);\nstored.append ([ previous, length ]);';

    test ('a local filled by a create-if-absent guard types WsArrayCache and reads len(stored.ToArray())', () => {
        const out = print (KEYS + READ + FILL + USE);
        expect (out).toContain ('var stored WsArrayCache');
        expect (out).toContain ('stored, _ = this.Ohlcvs[symbol][timeframe].(WsArrayCache)');
        expect (out).toContain ('var length int = len(stored.ToArray())');
        expect (out).not.toContain ('GetArrayLength(stored)');
    });

    test ('an exiting nil test before the loop: length and element reads keep the typed local (fails on the base printer)', () => {
        const out = print (KEYS + 'const stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);\nif (stored === undefined) {\n    return;\n}\n'
            + 'const bars: any[] = [];\nfor (let i = 0; i < stored.length; i++) {\n    const candle = stored[i];\n    bars.push (candle);\n}');
        expect (out).toContain ('var stored WsArrayCache');
        expect (out).toContain ('for i := 0; i < len(stored.ToArray()); i++ {');
        expect (out).not.toContain ('GetArrayLength(stored)');
    });

    test ('an entry read under a key listed from the book local: the entry exists (fails on the base printer)', () => {
        const out = print ('const book = this.safeDict (this.ohlcvs, symbol);\nif (book === undefined) {\n    return;\n}\nconst timeframes = Object.keys (book);\n'
            + 'for (let i = 0; i < timeframes.length; i++) {\n    const timeframe = timeframes[i];\n    const stored: ArrayCacheByTimestamp = book[timeframe];\n'
            + '    const length = stored.length;\n    stored.append ([ length ]);\n}', 'handle (symbol: string)');
        expect (out).toContain ('stored, _ = book[timeframe].(WsArrayCache)');
        expect (out).toContain ('var length int = len(stored.ToArray())');
        expect (out).not.toContain ('GetArrayLength(stored)');
    });

    test ('negative: no guard, the absent entry is the nil box and the helper stays', () => {
        const out = print (KEYS + 'const stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);\nconst length = stored.length;\nstored.append ([ length ]);');
        expect (out).toContain ('GetArrayLength(stored)');
        expect (out).not.toContain ('stored.ToArray()');
    });

    test ('negative: the length is read before the guard', () => {
        const out = print (KEYS + READ + 'const early = stored.length;\n' + FILL + 'stored.append ([ early ]);');
        expect (out).toContain ('GetArrayLength(stored)');
        expect (out).not.toContain ('stored.ToArray()');
    });

    test ('negative: an element store on the guarded local keeps the box', () => {
        const out = print (KEYS + 'const stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);\nif (stored === undefined) {\n    return;\n}\n'
            + 'stored[0] = message;\nconst length = stored.length;\nstored.append ([ length ]);');
        expect (out).toContain ('GetArrayLength(stored)');
        expect (out).not.toContain ('var stored WsArrayCache');
    });

    test ('negative: the nil test does not exit', () => {
        const out = print (KEYS + 'const stored = this.safeValue (this.safeDict (this.ohlcvs, symbol), timeframe);\nif (stored === undefined) {\n    this.options = {};\n}\n'
            + 'const length = stored.length;\nstored.append ([ length ]);');
        expect (out).toContain ('GetArrayLength(stored)');
        expect (out).not.toContain ('stored.ToArray()');
    });

    test ('negative: a book-local key that was not listed from the book may be missing', () => {
        const out = print ('const book = this.safeDict (this.ohlcvs, symbol);\nif (book === undefined) {\n    return;\n}\n'
            + 'const stored: ArrayCacheByTimestamp = book[timeframe];\nconst length = stored.length;\nstored.append ([ length ]);', 'handle (symbol: string, timeframe: string)');
        expect (out).toContain ('GetArrayLength(stored)');
        expect (out).not.toContain ('stored.ToArray()');
    });
});

// a defaulted safeListN local handed whole into an `any[]` slot of the same ws venue file is the slice the reader returns
describe ('h62g08 defaulted safeListN argument local', () => {
    const BASE = 'export type Dict = { [key: string]: any };\n'
        + 'export class Exchange {\n'
        + '    balance: Dict = {};\n'
        + '    safeListN (d: any, keys: any[], def: any = undefined): any[] { return def; }\n'
        + '    safeDict (d: any, k: any, def: any = undefined): Dict { return def; }\n'
        + '    safeString (d: any, k: any, def: any = undefined): string { return def; }\n'
        + '}\n';
    const HEAD = 'import { Exchange, Dict } from \'../base/Exchange\';\nexport class venue extends Exchange {\n';
    const CALLEE = '    handleRows (rows: any[], type: string) {\n        let last = type;\n        for (let i = 0; i < rows.length; i++) {\n'
        + '            const row = this.safeDict (rows, i);\n            last = this.safeString (row, \'c\', \'\');\n        }\n        return last;\n    }\n';
    const print = (body: string, folder = 'pro'): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h62g08b-'));
        try {
            fs.mkdirSync (path.join (tmp, 'ts', 'src', 'pro'), { 'recursive': true });
            fs.mkdirSync (path.join (tmp, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (tmp, 'ts', 'src', 'rest'), { 'recursive': true });
            fs.writeFileSync (path.join (tmp, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
            const file = path.join (tmp, 'ts', 'src', folder, 'venue.ts');
            fs.writeFileSync (file, HEAD + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const caller = (read: string, extra = '') => '    handle (message: Dict = {}) {\n        const rows = ' + read + ';\n' + extra + '        this.handleRows (rows, \'spot\');\n    }\n';

    test ('the local is a []any and the callee length is len (fails on the base printer)', () => {
        const out = print (caller ('this.safeListN (message, [ \'a\', \'b\' ], [])') + CALLEE);
        expect (out).toContain ('var rows []any = []any{}');
        expect (out).toContain ('for _, k := range []string{"a", "b"} {');
        expect (out).toContain ('if v, ok := message[k]; ok && v != nil && v != "" {');
        expect (out).not.toContain ('SafeListNSliceDefault');
        expect (out).toContain ('HandleRows(rows []any, typeVar string)');
        expect (out).toContain ('i < len(rows)');
        expect (out).not.toContain ('GetArrayLength(rows)');
    });

    test ('negative: no default, a missing key is the nil box', () => {
        const out = print (caller ('this.safeListN (message, [ \'a\', \'b\' ])') + CALLEE);
        expect (out).not.toContain ('SafeListNSliceDefault');
        expect (out).toContain ('GetArrayLength(rows)');
    });

    test ('negative: a non-empty default keeps the box', () => {
        const out = print (caller ('this.safeListN (message, [ \'a\', \'b\' ], [ message ])') + CALLEE);
        expect (out).not.toContain ('SafeListNSliceDefault');
        expect (out).toContain ('GetArrayLength(rows)');
    });

    test ('negative: the local escapes into a store', () => {
        const out = print (caller ('this.safeListN (message, [ \'a\', \'b\' ], [])', '        this.balance[\'info\'] = rows;\n') + CALLEE);
        expect (out).not.toContain ('SafeListNSliceDefault');
        expect (out).toContain ('GetArrayLength(rows)');
    });

    test ('negative: outside the ws tree nothing changes', () => {
        const out = print (caller ('this.safeListN (message, [ \'a\', \'b\' ], [])') + CALLEE, 'rest');
        expect (out).not.toContain ('SafeListNSliceDefault');
    });

    test ('negative: a callee slot that is not `any[]` keeps the box', () => {
        const out = print (caller ('this.safeListN (message, [ \'a\', \'b\' ], [])') + CALLEE.replace ('rows: any[]', 'rows: any'));
        expect (out).not.toContain ('SafeListNSliceDefault');
        expect (out).toContain ('GetArrayLength(rows)');
    });
});
