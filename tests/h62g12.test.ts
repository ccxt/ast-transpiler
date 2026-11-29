import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a ws tuple holder received from this.watch / this.watchMultiple reads the list-valued twin and indexes its slots
describe ('h62g12: ws tuple holders of a resolved (symbol, timeframe, cache) triple', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nexport type Int = number | undefined;\nclass BaseExchange {\n'
        + '    newUpdates: boolean = false;\n'
        + '    async watch (url: string, messageHash: string, message: any = undefined): Promise<any> { return url; }\n'
        + '    async watchMultiple (url: string, messageHashes: string[], message: any = undefined): Promise<any> { return url; }\n'
        + '    filterBySinceLimit (array: any, since: Int = undefined, limit: Int = undefined, key: any = 0, tail = false): any { return array; }\n'
        + '    createOHLCVObject (symbol: any, timeframe: any, data: any): any { return data; }\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    market (symbol: string): Dict { return {}; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h62g12-'));
        const cwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, Str, Int } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n');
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
    const TAIL = '        let limitResolved: Int = limit;\n        if (this.newUpdates) {\n            limitResolved = candles.getLimit (symbol, limit);\n        }\n'
        + '        const filtered = this.filterBySinceLimit (candles, since, limitResolved, 0, true);\n        return this.createOHLCVObject (symbol, timeframe, filtered);\n    }\n';
    const MULTI = '    async watchOHLCVForSymbols (url: string, hashes: string[], since: Int = undefined, limit: Int = undefined) {\n'
        + '        const [ symbol, timeframe, candles ] = await this.watchMultiple (url, hashes);\n' + TAIL;
    const ALIASED = '    async watchOHLCVForSymbols (url: string, hashes: string[], since: Int = undefined, limit: Int = undefined) {\n'
        + '        const res: any[] = await this.watchMultiple (url, hashes);\n        const [ symbol, timeframe, candles ] = res;\n' + TAIL;
    const SINGLE = '    async watchOHLCV (url: string, hash: string, since: Int = undefined, limit: Int = undefined) {\n'
        + '        const result = await this.watch (url, hash);\n        const ohlcv = result[2];\n        return this.filterBySinceLimit (ohlcv, since, limit, 0, true);\n    }\n';
    test ('a destructured triple receives the list twin and indexes its slots (fails on the base printer)', () => {
        const out = print (HANDLER + MULTI);
        expect (out).toContain ('<-this.WatchMultipleList(url, hashes)');
        expect (out).toContain ('symbol := symboltimeframecandlesVariable[0]');
        expect (out).toContain ('timeframe := symboltimeframecandlesVariable[1]');
        expect (out).toContain ('candles := symboltimeframecandlesVariable[2]');
        expect (out).not.toContain ('GetValue(symboltimeframecandlesVariable');
    });
    test ('a holder local destructured once, and a single slot read', () => {
        const aliased = print (HANDLER + ALIASED);
        expect (aliased).toContain ('res := (<-this.WatchMultipleList(url, hashes))');
        expect (aliased).toContain ('candles := symboltimeframecandlesVariable[2]');
        expect (aliased).not.toContain ('GetValue(symboltimeframecandlesVariable');
        const single = print (HANDLER + SINGLE);
        expect (single).toContain ('result := (<-this.WatchList(url, hash))');
        expect (single).toContain ('= result[2]');
        expect (single).not.toContain ('GetValue(result');
    });
    const kept = (out: string) => {
        expect (out).not.toContain ('WatchMultipleList(');
        expect (out).not.toContain ('WatchList(');
        expect (out).toContain ('GetValue(');
    };
    test ('negative: no handler of the file resolves a triple', () => {
        kept (print (MULTI));
        kept (print (HANDLER.replace ('[ symbol, timeframe, stored ]', '[ stored ]') + MULTI));
        kept (print (HANDLER.replace ('[ symbol, timeframe, stored ]', 'stored') + SINGLE));
    });
    test ('negative: a key slot handed to a string parameter or read elsewhere keeps the deref', () => {
        kept (print (HANDLER + MULTI.replace ('        let limitResolved', '        const market = this.market (symbol);\n        this.keep (market);\n        let limitResolved')));
        kept (print (HANDLER + MULTI.replace ('        let limitResolved', '        this.keep (timeframe);\n        let limitResolved')));
    });
    test ('negative: an escaping or rebound holder, a wider pattern, another slot', () => {
        kept (print (HANDLER + ALIASED.replace ('        let limitResolved', '        this.keep (res);\n        let limitResolved')));
        kept (print (HANDLER + SINGLE.replace ('result[2]', 'result[0]')));
        kept (print (HANDLER + MULTI.replace ('[ symbol, timeframe, candles ] = await', '[ symbol, timeframe, candles, extra ] = await')));
        kept (print (HANDLER + MULTI.replace ('const [ symbol', 'let [ symbol')));
    });
    test ('negative: a venue that overrides watchMultiple, or awaits another producer', () => {
        kept (print (HANDLER + MULTI + '    async watchMultiple (url: string, messageHashes: string[], message: any = undefined): Promise<any> {\n        return this.keep (url);\n    }\n'));
        kept (print (HANDLER + MULTI.replace ('await this.watchMultiple (url, hashes)', 'await this.keep (url)')));
    });
});
