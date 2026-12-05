import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

test('h122: C# Int64? call sites pass typed Int64?/Int64/int, null, and literals without ToInt64Arg', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h122-toint64arg-'));
    try {
        const srcFile = path.join(dir, 'ts', 'src', 'venue.ts');
        const testFile = path.join(dir, 'ts', 'src', 'test', 'Exchange', 'Ws', 'test.watchThing.ts');
        fs.mkdirSync(path.dirname(srcFile), { recursive: true });
        fs.mkdirSync(path.dirname(testFile), { recursive: true });
        fs.writeFileSync(srcFile, [
            'class Exchange {',
            '    filterBySinceLimit (arr, since = undefined, limit = undefined) { return arr; }',
            '    parseItems (arr, since = undefined, limit = undefined) {',
            '        this.filterBySinceLimit (arr, since, limit);',
            '        this.filterBySinceLimit (arr, undefined, 10);',
            '        return this.filterBySinceLimit (arr, 0, limit);',
            '    }',
            '}',
        ].join('\n') + '\n');
        fs.writeFileSync(testFile, [
            'async function testWatchThing (exchange, symbol) {',
            '    const limit = 10;',
            '    return await exchange.watchThing (symbol, limit);',
            '}',
        ].join('\n') + '\n');
        const config = {
            verbose: false,
            csharp: {
                coreArgTypes: { filterBySinceLimit: { 1: 'Int64?', 2: 'Int64?' }, parseItems: { 1: 'Int64?', 2: 'Int64?' }, watchThing: { 1: 'Int64?' } },
                callSiteArgTypes: { filterBySinceLimit: { 1: 'Int64?', 2: 'Int64?' }, watchThing: { 1: 'Int64?' } },
                parser: { NUM_LINES_END_FILE: 0 },
            },
        };
        const outSrc = new Transpiler(config as any).transpileCSharpByPath(srcFile).content;
        expect(outSrc).not.toContain('ToInt64Arg');
        expect(outSrc).toContain('this.filterBySinceLimit(arr, since, limit);');
        expect(outSrc).toContain('this.filterBySinceLimit(arr, null, 10L);');
        expect(outSrc).toContain('return this.filterBySinceLimit(arr, 0L, limit);');
        const outTest = new Transpiler(config as any).transpileCSharpByPath(testFile).content;
        expect(outTest).not.toContain('ToInt64Arg');
        expect(outTest).toContain('exchange.watchThing(symbol, limit)');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
