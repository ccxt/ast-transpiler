import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: BaseExchange array/list indexing eliminates GetArrayLength and GetValue', () => {
    const transpile = (src: string, unifiedSliceParams: { [method: string]: { [index: number]: string } } = {}): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h103g02-'));
        try {
            const file = path.join (tmp, 'ts', 'src', 'base', 'Exchange.ts');
            fs.mkdirSync (path.dirname (file), { recursive: true });
            fs.writeFileSync (file, src);
            const t = new Transpiler ({ verbose: false, go: { unifiedSliceParams } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const preamble =
        'export type Dict = { [key: string]: any };\n' +
        'export type Str = string | undefined;\n' +
        'export type Int = number | undefined;\n' +
        'export type IndexType = string | number;\n';

    const safeOrderSrc = (extra = '', methodName = 'safeOrder', key = 'fees', className = 'BaseExchange', sink = 'tradeFeeCopies.push (this.extend ({}, tradeFee));') =>
        preamble +
        `export class ${className} {\n` +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: Dict | any[] | undefined, k: any, d: any = undefined): Str { return undefined; }\n' +
        '    extend (...args: any[]): Dict { return {}; }\n' +
        `    ${methodName} (order: Dict): any {\n` +
        '        let trades: Dict[] = [];\n' +
        '        const tradeFeeCopies: any[] = [];\n' +
        '        for (let i = 0; i < trades.length; i++) {\n' +
        '            const trade = trades[i];\n' +
        "            const s = this.safeString (trade, 'symbol');\n" +
        '            if (s !== undefined) {\n' +
        extra +
        `                const tradeFees = this.safeList (trade, '${key}');\n` +
        '                if (tradeFees !== undefined) {\n' +
        '                    for (let j = 0; j < tradeFees.length; j++) {\n' +
        '                        const tradeFee = tradeFees[j];\n' +
        `                        ${sink}\n` +
        '                    }\n' +
        '                }\n' +
        '            }\n' +
        '        }\n' +
        '        return tradeFeeCopies;\n' +
        '    }\n' +
        '}\n';

    test ('positive: BaseExchange.safeOrder tradeFees reads natively with len and slice index', () => {
        const out = transpile (safeOrderSrc ());
        expect (out).toContain ('var tradeFees []any');
        expect (out).toContain ('tradeFees, _ = trade["fees"].([]any)');
        expect (out).toContain ('j < len(tradeFees)');
        expect (out).toContain ('var tradeFee any = tradeFees[j]');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('SafeListTyped(');
        expect (out).not.toContain ('DerefScalar(');
    });

    test ('negative: safeOrder tradeFees with escaping element sink keeps GetArrayLength and GetValue', () => {
        const out = transpile (safeOrderSrc ('', 'safeOrder', 'fees', 'BaseExchange', 'tradeFeeCopies.push (tradeFee);'));
        expect (out).toContain ('GetArrayLength(tradeFees)');
        expect (out).toContain ('GetValue(tradeFees, j)');
    });

    test ('negative: safeOrder writing trade fees keeps GetArrayLength and GetValue', () => {
        const out = transpile (safeOrderSrc ("                trade['fees'] = [];\n"));
        expect (out).toContain ('GetArrayLength(tradeFees)');
    });

    test ('negative: non-BaseExchange class keeps GetArrayLength', () => {
        const out = transpile (safeOrderSrc ('', 'safeOrder', 'fees', 'SomeVenue'));
        expect (out).toContain ('GetArrayLength(tradeFees)');
    });

    const filterByKeySrc = (resultType = 'Dict[]', readRow = true) =>
        preamble +
        'export class BaseExchange {\n' +
        '    safeString (o: Dict | any[] | undefined, k: any, d: any = undefined): Str { return undefined; }\n' +
        '    filterByKey (objects: any[], key: IndexType, value: Str = undefined) {\n' +
        `        const result: ${resultType} = [];\n` +
        '        for (let i = 0; i < objects.length; i++) {\n' +
        (readRow ? '            const objectValue = this.safeString (objects[i], key);\n' : '            const objectValue: Str = undefined;\n') +
        '            if ((value === undefined) || (objectValue === value)) {\n' +
        '                result.push (objects[i]);\n' +
        '            }\n' +
        '        }\n' +
        '        return result;\n' +
        '    }\n' +
        '}\n';

    test ('positive: filterByKey pushes objects[i] natively into Dict[]', () => {
        const out = transpile (filterByKeySrc (), { 'filterByKey': { 0: '[]any' } });
        expect (out).toContain ('result = append(result, objects[i])');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('DerefScalar(');
    });

    test ('negative: filterByKey into any[] keeps GetValue', () => {
        const out = transpile (filterByKeySrc ('any[]', true), { 'filterByKey': { 0: '[]any' } });
        expect (out).toContain ('GetValue(objects, i)');
    });

    test ('negative: filterByKey without dict slot read keeps GetValue', () => {
        const out = transpile (filterByKeySrc ('Dict[]', false), { 'filterByKey': { 0: '[]any' } });
        expect (out).toContain ('GetValue(objects, i)');
    });

    const removeRepeatedSrc = (guard = 'if (uniqValue !== undefined && !(uniqValue in uniqueDic))', defaultArg = '') =>
        preamble +
        'export class BaseExchange {\n' +
        '    safeString (o: Dict | any[] | undefined, k: any, d: any = undefined): Str { return undefined; }\n' +
        '    safeStringN (o: object, k: any[], d: any = undefined): Str { return undefined; }\n' +
        '    removeRepeatedElementsFromArray (input: any[], fallbackToTimestamp: boolean = true): any[] {\n' +
        '        const uniqueDic: Dict = {};\n' +
        '        const uniqueResult: Dict[] = [];\n' +
        '        for (let i = 0; i < input.length; i++) {\n' +
        '            const entry = input[i];\n' +
        `            let uniqValue = this.safeString (entry, 'id'${defaultArg});\n` +
        '            if (fallbackToTimestamp) {\n' +
        "                uniqValue = this.safeStringN (entry, [ 'id', 'timestamp', 0 ]);\n" +
        '            }\n' +
        `            ${guard} {\n` +
        '                uniqueDic[uniqValue] = 1;\n' +
        '                uniqueResult.push (entry);\n' +
        '            }\n' +
        '        }\n' +
        '        return uniqueResult;\n' +
        '    }\n' +
        '}\n';

    test ('positive: removeRepeatedElementsFromArray binds entry = input[i] natively', () => {
        const out = transpile (removeRepeatedSrc (), { 'removeRepeatedElementsFromArray': { 0: '[]any' } });
        expect (out).toContain ('var entry any = input[i]');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('DerefScalar(');
    });

    test ('negative: removeRepeatedElementsFromArray without non-nil guard keeps GetValue', () => {
        const out = transpile (removeRepeatedSrc ('if (fallbackToTimestamp)'), { 'removeRepeatedElementsFromArray': { 0: '[]any' } });
        expect (out).toContain ('GetValue(input, i)');
    });

    test ('negative: removeRepeatedElementsFromArray with defaulted reader keeps GetValue', () => {
        const out = transpile (removeRepeatedSrc ('if (uniqValue !== undefined && !(uniqValue in uniqueDic))', ", 'fallback'"), { 'removeRepeatedElementsFromArray': { 0: '[]any' } });
        expect (out).toContain ('GetValue(input, i)');
    });

    const convertOhlcvSrc = (paramType = 'number[][]') =>
        preamble +
        'export class BaseExchange {\n' +
        '    safeInteger (o: object, k: any, d: any = undefined): Int { return undefined; }\n' +
        `    convertOHLCVToTradingView (ohlcvs: ${paramType}, open = 'o', volume = 'v'): Dict {\n` +
        '        const result: Dict = {};\n' +
        '        result[open] = [];\n' +
        '        result[volume] = [];\n' +
        '        for (let i = 0; i < ohlcvs.length; i++) {\n' +
        '            const ohlcv = ohlcvs[i] as any[];\n' +
        '            const resultOpen = result[open];\n' +
        '            resultOpen.push (ohlcv[1]);\n' +
        '            const resultVolume = result[volume];\n' +
        '            resultVolume.push (ohlcv[5]);\n' +
        '        }\n' +
        '        return result;\n' +
        '    }\n' +
        '}\n';

    test ('positive: convertOHLCVToTradingView bounds-checks row elements without GetValue', () => {
        const out = transpile (convertOhlcvSrc (), { 'convertOHLCVToTradingView': { 0: '[][]any' } });
        expect (out).toContain ('if len(ohlcvs[i]) > 1 {');
        expect (out).toContain ('resultOpen = append(resultOpen, ohlcvs[i][1])');
        expect (out).toContain ('resultOpen = append(resultOpen, nil)');
        expect (out).toContain ('if len(ohlcvs[i]) > 5 {');
        expect (out).toContain ('resultVolume = append(resultVolume, ohlcvs[i][5])');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('func() any');
    });

    test ('negative: convertOHLCVToTradingView on string[][] keeps GetValue', () => {
        const out = transpile (convertOhlcvSrc ('string[][]'), { 'convertOHLCVToTradingView': { 0: '[][]any' } });
        expect (out).toContain ('GetValue(ohlcvs[i], 1)');
    });

    test ('negative: convertOHLCVToTradingView on any[][] keeps GetValue', () => {
        const out = transpile (convertOhlcvSrc ('any[][]'), { 'convertOHLCVToTradingView': { 0: '[][]any' } });
        expect (out).toContain ('GetValue(');
    });
});
