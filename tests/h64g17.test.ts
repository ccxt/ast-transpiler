import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a ws tuple holder received through a venue wrapper that only returns the awaited watch is asserted []any and its slots are indexed
describe ('h64g17: ws tuple holders received through a venue wrapper', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type List = any[];\nexport type Str = string | undefined;\nexport type Int = number | undefined;\nclass BaseExchange {\n'
        + '    newUpdates: boolean = false;\n'
        + '    async watch (url: string, messageHash: string, message: any = undefined): Promise<any> { return url; }\n'
        + '    async watchMultiple (url: string, messageHashes: string[], message: any = undefined): Promise<any> { return url; }\n'
        + '    filterBySinceLimit (array: any, since: Int = undefined, limit: Int = undefined, key: any = 0, tail = false): any { return array; }\n'
        + '    createOHLCVObject (symbol: any, timeframe: any, data: any): any { return data; }\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    market (symbol: string): Dict { return {}; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g17-'));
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
    const WRAPPER = '    async subscribePublic (url: string, hashes: string[]) {\n        const extra = this.keep (url);\n        if (extra === undefined) {\n            return await this.watch (url, \'one\');\n        }\n'
        + '        return await this.watchMultiple (url, hashes);\n    }\n';
    const TAIL = '        let limitResolved: Int = limit;\n        if (this.newUpdates) {\n            limitResolved = candles.getLimit (symbol, limit);\n        }\n'
        + '        const filtered = this.filterBySinceLimit (candles, since, limitResolved, 0, true);\n        return this.createOHLCVObject (symbol, timeframe, filtered);\n    }\n';
    const MULTI = '    async watchOHLCVForSymbols (url: string, hashes: string[], since: Int = undefined, limit: Int = undefined) {\n'
        + '        const [ symbol, timeframe, candles ] = await this.subscribePublic (url, hashes);\n' + TAIL;
    const SINGLE = '    async watchOHLCV (url: string, hashes: string[], since: Int = undefined, limit: Int = undefined) {\n'
        + '        const result: List = await this.subscribePublic (url, hashes);\n        const ohlcv = result[2];\n        return this.filterBySinceLimit (ohlcv, since, limit, 0, true);\n    }\n';
    test ('a triple destructured from the wrapper indexes an asserted list (fails on the base printer)', () => {
        const out = print (HANDLER + WRAPPER + MULTI);
        expect (out).toContain ('symboltimeframecandlesVariable, _ := PanicOnError((<-this.SubscribePublic(url, hashes))).([]any)');
        expect (out).toContain ('symbol := symboltimeframecandlesVariable[0]');
        expect (out).toContain ('timeframe := symboltimeframecandlesVariable[1]');
        expect (out).toContain ('candles := symboltimeframecandlesVariable[2]');
        expect (out).not.toContain ('GetValue(symboltimeframecandlesVariable');
    });
    test ('a List holder of the wrapper read at slot 2 (fails on the base printer)', () => {
        const out = print (HANDLER + WRAPPER + SINGLE);
        expect (out).toContain ('= result[2]');
        expect (out).not.toContain ('GetValue(result');
    });
    const kept = (out: string) => {
        expect (out).not.toContain ('Variable[');
        expect (out).not.toContain ('result[2]');
        expect (out).toContain ('GetValue(');
    };
    test ('negative: a wrapper that can return nil, another kind, or nothing', () => {
        kept (print (HANDLER + WRAPPER.replace ('return await this.watch (url, \'one\');', 'return undefined;') + MULTI));
        kept (print (HANDLER + WRAPPER.replace ('return await this.watch (url, \'one\');', 'return this.market (url);') + MULTI));
        kept (print (HANDLER + WRAPPER.replace ('        return await this.watchMultiple (url, hashes);\n', '        await this.watchMultiple (url, hashes);\n') + MULTI));
        kept (print (HANDLER + WRAPPER.replace ('return await this.watchMultiple (url, hashes);', 'return this.keep (await this.watchMultiple (url, hashes));') + SINGLE));
    });
    test ('negative: no handler of the file resolves a triple, or the producer is not a method of the class', () => {
        kept (print (WRAPPER + MULTI));
        kept (print (HANDLER.replace ('[ symbol, timeframe, stored ]', 'stored') + WRAPPER + SINGLE));
        kept (print (HANDLER + MULTI.replace ('await this.subscribePublic (url, hashes)', 'await this.keep (url)')));
    });
    test ('negative: a key slot read elsewhere, a wider or mutable pattern, an escaping or untyped holder, another slot', () => {
        kept (print (HANDLER + WRAPPER + MULTI.replace ('        let limitResolved', '        this.keep (timeframe);\n        let limitResolved')));
        kept (print (HANDLER + WRAPPER + MULTI.replace ('[ symbol, timeframe, candles ] = await', '[ symbol, timeframe, candles, extra ] = await')));
        kept (print (HANDLER + WRAPPER + MULTI.replace ('const [ symbol', 'let [ symbol')));
        kept (print (HANDLER + WRAPPER + SINGLE.replace ('        const ohlcv = result[2];', '        this.keep (result);\n        const ohlcv = result[2];')));
        kept (print (HANDLER + WRAPPER + SINGLE.replace ('result: List', 'result')));
        kept (print (HANDLER + WRAPPER + SINGLE.replace ('result[2]', 'result[0]')));
    });
});
