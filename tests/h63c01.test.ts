import { Transpiler } from '../src/transpiler';
import { describe, test, expect } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'NUM_LINES_END_FILE': 0, 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };
const HELPERS = '    async watch (a: any): Promise<any> { return a; }\n    safeString (a: any, b: any, c: any = undefined): string | undefined { return undefined; }\n    use (a: any): any { return a; }\n    sortBy (a: any, b: any): any[] { return a; }\n    groupBy (a: any): { [key: string]: Dict[] } { return a; }\n    parseEvent (a: any): { markets: Dict[] } { return a; }\n';

function emit (body: string, sub = 'src'): string {
    const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
    // the embedding build layer's record of the loop counter
    t.csharpTranspiler.csharpLocalTypeOf = (n: any) => ((n?.text === 'k') ? 'int' : undefined);
    t.csharpTranspiler.csharpExpressionTypeResolver = (n: any) => ((n?.text === 'k') ? 'int' : undefined);
    const dir = path.join (fs.mkdtempSync (path.join (os.tmpdir (), 'h63c01-')), 'ts', sub);
    fs.mkdirSync (dir, { recursive: true });
    const file = path.join (dir, 'venue.ts');
    fs.writeFileSync (file, 'type Dict = { [key: string]: any };\ntype List = Array<any>;\nclass Test {\n' + HELPERS + body + '\n}\n');
    return t.transpileCSharpByPath (file).content;
}

const WATCH = (decl: string, rest: string) => '    async watchIt (url: string) {\n        ' + decl + '\n' + rest + '    }';

describe ('h63c01 a List-annotated local read only by index or length', () => {
    test ('an awaited this-call declares the list and its literal slot reads the indexer', () => {
        const out = emit (WATCH ('const result: List = await this.watch (url);', '        const stored = result[2];\n        return stored;\n'));
        expect (out).toContain ('IList<object> result = (await this.watch(url) as IList<object>);');
        expect (out).toContain ('(result != null && 2 < result.Count ? result[2] : null)');
        expect (out).not.toContain ('getValue(result');
    });
    test ('a counted loop over the awaited list reads Count and the element natively', () => {
        const out = emit (WATCH ('const stocks: List = await this.watch (url) as List;', '        for (let k = 0; k < stocks.length; k++) {\n            const stock = stocks[k];\n            this.use (stock);\n        }\n'));
        expect (out).toContain ('IList<object> stocks = (await this.watch(url) as IList<object>);');
        expect (out).not.toContain ('getArrayLength(stocks)');
        expect (out).toContain ('k < (stocks?.Count ?? 0)');
        expect (out).toContain ('object stock = stocks[k];');
        expect (out).not.toContain ('getValue(stocks');
    });
    test ('an element read of another list declares the row list', () => {
        const out = emit ('    level (rows: any[], i: number) {\n        const bidLevel: List = rows[i];\n        const parts = bidLevel[2];\n        return this.safeString (parts, 0, \'\');\n    }');
        expect (out).toMatch (/IList<object> bidLevel = \(.* as IList<object>\);/);
        expect (out).toContain ('(bidLevel != null && 2 < bidLevel.Count ? bidLevel[2] : null)');
        expect (out).not.toContain ('getValue(bidLevel');
    });
    test ('an unannotated keyed read the checker types as an array declares the list', () => {
        const out = emit ('    tiers (rows: any, marketId: string) {\n        const grouped = this.groupBy (rows);\n        const entry = grouped[marketId];\n        for (let k = 0; k < entry.length; k++) {\n            this.use (entry[k]);\n        }\n        return this.sortBy (entry, \'id\');\n    }');
        expect (out).toMatch (/IList<object> entry = \(.* as IList<object>\);/);
        expect (out).not.toContain ('getArrayLength(entry)');
        expect (out).not.toContain ('getValue(entry');
        expect (out).toContain ('this.sortBy(entry, "id")');
    });
    test ('an index bounded by a length local reads the guarded indexer', () => {
        const out = emit ('    register (raw: any) {\n        const parsedEvent = this.parseEvent (raw);\n        const parsedMarkets = parsedEvent[\'markets\'];\n        const n = parsedMarkets.length;\n        for (let k = 0; k < n; k++) {\n            this.use (parsedMarkets[k]);\n        }\n    }');
        expect (out).toMatch (/IList<object> parsedMarkets = \(.* as IList<object>\);/);
        expect (out).toContain ('(parsedMarkets?.Count ?? 0)');
        expect (out).toContain ('this.use((parsedMarkets != null && k < parsedMarkets.Count ? parsedMarkets[k] : null))');
    });
    test ('an unannotated keyed read of an any value, or one handed to another call, keeps the box', () => {
        expect (emit ('    tiers (grouped: Dict, marketId: string) {\n        const entry = grouped[marketId];\n        return entry[0];\n    }')).not.toContain ('IList<object> entry');
        expect (emit ('    tiers (rows: any, marketId: string) {\n        const grouped = this.groupBy (rows);\n        const entry = grouped[marketId];\n        this.use (entry);\n        return entry[0];\n    }')).not.toContain ('IList<object> entry');
        expect (emit ('    tiers (grouped: { [key: string]: Dict[] }, marketId: string) {\n        const entry = grouped[marketId];\n        return entry[0];\n    }')).not.toContain ('IList<object> entry');
        expect (emit ('    tiers (grouped: { [key: string]: string }, marketId: string) {\n        const entry = grouped[marketId];\n        return entry[0];\n    }')).not.toContain ('IList<object> entry');
    });
    test ('a local handed to a call, written, re-bound or unannotated keeps the box', () => {
        expect (emit (WATCH ('const result: List = await this.watch (url);', '        this.use (result);\n        return result[2];\n'))).toContain ('object result = await this.watch(url);');
        expect (emit (WATCH ('const result: List = await this.watch (url);', '        result[2] = 1;\n        return result[2];\n'))).toContain ('object result = await this.watch(url);');
        expect (emit (WATCH ('let result: List = await this.watch (url);', '        return result[2];\n'))).not.toContain ('IList<object> result');
        expect (emit (WATCH ('const result = await this.watch (url);', '        return result[2];\n'))).toContain ('object result = await this.watch(url);');
        expect (emit (WATCH ('const result: Dict = await this.watch (url);', '        return result[2];\n'))).not.toContain ('IList<object> result');
    });
    test ('a string-key read, a plain call initializer and a test source keep the box', () => {
        expect (emit (WATCH ('const result: List = await this.watch (url);', '        return result[\'k\'];\n'))).toContain ('object result = await this.watch(url);');
        expect (emit (WATCH ('const result: List = this.use (url);', '        return result[2];\n'))).not.toContain ('IList<object> result');
        expect (emit (WATCH ('const result: List = await this.watch (url);', '        return result[2];\n'), 'src/test')).toContain ('object result = await this.watch(url);');
    });
});
