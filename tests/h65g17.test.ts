import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// ws tuple holders through a wrapper with a guarded `return undefined`, an `any[]` holder, rows of a ws list cache local
describe ('h65g17: guarded ws wrappers, any[] tuple holders and ws cache row reads', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type List = any[];\nexport type Str = string | undefined;\nexport type Int = number | undefined;\nclass ArrayCache extends Array<any> {}\nclass BaseExchange {\n'
        + '    newUpdates: boolean = false;\n    orders: ArrayCache | undefined = undefined;\n'
        + '    async watch (url: string, messageHash: string, message: any = undefined): Promise<any> { return url; }\n'
        + '    async watchMultiple (url: string, messageHashes: string[], message: any = undefined): Promise<any> { return url; }\n'
        + '    filterBySinceLimit (array: any, since: Int = undefined, limit: Int = undefined, key: any = 0, tail = false): any { return array; }\n'
        + '    createOHLCVObject (symbol: any, timeframe: any, data: any): any { return data; }\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h65g17-'));
        const cwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, List, Str, Int } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n');
            process.chdir (dir);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const HANDLER = '    handleOHLCV (client: any, message: Dict) {\n        const symbol = this.safeString (message, \'s\');\n        const timeframe = this.safeString (message, \'t\');\n'
        + '        const stored = this.keep (message);\n        client.resolve ([ symbol, timeframe, stored ], \'multi\');\n    }\n';
    const GUARDED = '    async watchPublic (url: string, hashes: string[], unwatch: boolean = false) {\n        if (unwatch) {\n            this.keep (url);\n            return undefined;\n        }\n'
        + '        return await this.watchMultiple (url, hashes);\n    }\n';
    const PLAIN = '    async watchStream (url: string, hashes: string[]) {\n        return await this.watchMultiple (url, hashes);\n    }\n';
    const TAIL = '        let limitResolved: Int = limit;\n        if (this.newUpdates) {\n            limitResolved = candles.getLimit (symbol, limit);\n        }\n'
        + '        const filtered = this.filterBySinceLimit (candles, since, limitResolved, 0, true);\n        return this.createOHLCVObject (symbol, timeframe, filtered);\n    }\n';
    const MULTI = '    async watchOHLCVForSymbols (url: string, hashes: string[], since: Int = undefined, limit: Int = undefined) {\n'
        + '        const [ symbol, timeframe, candles ] = await this.watchPublic (url, hashes);\n' + TAIL;
    const HELD = '    async watchOHLCVForSymbols (url: string, hashes: string[], since: Int = undefined, limit: Int = undefined) {\n'
        + '        const res: any[] = await this.watchStream (url, hashes);\n        const [ symbol, timeframe, candles ] = res;\n' + TAIL;
    test ('a triple from a wrapper whose undefined exit is guarded by an omitted false flag (fails on the base printer)', () => {
        const out = print (HANDLER + GUARDED + MULTI);
        expect (out).toContain ('symboltimeframecandlesVariable, _ := PanicOnError((<-this.WatchPublic(url, hashes))).([]any)');
        expect (out).toContain ('symbol := symboltimeframecandlesVariable[0]');
        expect (out).toContain ('candles := symboltimeframecandlesVariable[2]');
        expect (out).not.toContain ('GetValue(');
    });
    test ('an any[] holder of a wrapper destructured once (fails on the base printer)', () => {
        const out = print (HANDLER + PLAIN + HELD);
        expect (out).toContain ('res, _ := PanicOnError((<-this.WatchStream(url, hashes))).([]any)');
        expect (out).toContain ('symbol := symboltimeframecandlesVariable[0]');
        expect (out).not.toContain ('GetValue(');
    });
    const kept = (out: string) => {
        expect (out).not.toContain ('Variable[');
        expect (out).not.toContain ('.([]any)');
        expect (out).toContain ('GetValue(');
    };
    test ('negative: the flag is passed, written, defaults to true, or the nil exit is unguarded', () => {
        kept (print (HANDLER + GUARDED + MULTI.replace ('(url, hashes)', '(url, hashes, true)')));
        kept (print (HANDLER + GUARDED.replace ('        if (unwatch) {', '        unwatch = true;\n        if (unwatch) {') + MULTI));
        kept (print (HANDLER + GUARDED.replace ('unwatch: boolean = false', 'unwatch: boolean = true') + MULTI));
        kept (print (HANDLER + GUARDED.replace ('if (unwatch) {', 'if (this.newUpdates) {') + MULTI));
        kept (print (HANDLER + GUARDED.replace ('return undefined;', 'return this.keep (url);') + MULTI));
    });
    test ('negative: an any[] holder that escapes, is unannotated, or has no triple handler', () => {
        kept (print (HANDLER + PLAIN + HELD.replace ('        const [ symbol', '        this.keep (res);\n        const [ symbol')));
        kept (print (HANDLER + PLAIN + HELD.replace ('res: any[]', 'res')));
        kept (print (PLAIN + HELD));
    });
    const CACHE = '    handleOrder (client: any, message: Dict) {\n        const stored = this.orders;\n';
    test ('a row of a ws list cache local reads the cache array under a nil and bounds test (fails on the base printer)', () => {
        const out = print (CACHE + '        for (let i = 0; i < stored.length; i++) {\n            const row = stored[i];\n            this.keep (row);\n        }\n'
            + '        const first = stored[0];\n        this.keep (first);\n    }\n');
        expect (out).toContain ('var stored WsArrayCache = this.Orders');
        expect (out).toContain ('if rowRows := stored.ToArray(); i < len(rowRows) {');
        expect (out).toContain ('row = rowRows[i]');
        expect (out).toContain ('if stored != nil {');
        expect (out).toContain ('if firstRows := stored.ToArray(); len(firstRows) > 0 {');
        expect (out).toContain ('first = firstRows[0]');
        expect (out).not.toContain ('GetValue(stored');
    });
    test ('negative: a string key, a boxed index, a non-cache receiver keep the helper', () => {
        expect (print (CACHE + '        const key = this.safeString (message, \'k\');\n        const row = stored[key];\n        this.keep (row);\n    }\n')).toContain ('GetValue(stored, key)');
        expect (print (CACHE + '        const n = this.keep (message);\n        const row = stored[n];\n        this.keep (row);\n    }\n')).toContain ('GetValue(stored, n)');
        expect (print ('    handleOrder (client: any, message: Dict) {\n        const stored = this.keep (message);\n        const row = stored[0];\n        this.keep (row);\n    }\n')).toContain ('GetValue(stored, 0)');
    });
});
