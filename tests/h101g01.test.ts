import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: safeOrder orderDict trades member reads natively without ArrayTyped', () => {
    const makeExchange = (bodyExtra: string, methodName = 'safeOrder', key = 'trades', className = 'BaseExchange') =>
        'export type Dict = { [key: string]: any };\n' +
        `export class ${className} {\n` +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        `    ${methodName} (order: Dict): any {\n` +
        '        let orderDict: Dict = order;\n' +
        '        if (order === undefined) {\n' +
        '            orderDict = {};\n' +
        '        }\n' +
        bodyExtra +
        '        let trades: Dict[] = [];\n' +
        `        trades = this.safeList (orderDict, '${key}', []);\n` +
        '        return trades;\n' +
        '    }\n' +
        '}\n';
    const transpile = (src: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h101g01-'));
        try {
            const file = path.join (tmp, 'ts', 'src', 'base', 'Exchange.ts');
            fs.mkdirSync (path.dirname (file), { recursive: true });
            fs.writeFileSync (file, src);
            const t = new Transpiler ({ verbose: false, go: {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };
    test ('positive: Exchange.safeOrder orderDict trades prints comma-ok without ArrayTyped', () => {
        const out = transpile (makeExchange (''));
        expect (out).toContain ('trades, _ = orderDict["trades"].([]any)');
        expect (out).toContain ('trades = []any{}');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('other key on typed orderDict also reads natively via comma-ok without ArrayTyped', () => {
        const out = transpile (makeExchange ('', 'safeOrder', 'fees'));
        expect (out).toContain ('trades, _ = orderDict["fees"].([]any)');
        expect (out).toContain ('trades = []any{}');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('negative: other method name keeps ArrayTyped', () => {
        const out = transpile (makeExchange ('', 'otherOrder', 'trades'));
        expect (out).toContain ('trades = ArrayTyped(this.SafeList(orderDict, "trades", []any{}))');
    });
    test ('writing orderDict trades in body still reads natively via comma-ok without ArrayTyped', () => {
        const out = transpile (makeExchange ("        orderDict['trades'] = [];\n"));
        expect (out).toContain ('trades, _ = orderDict["trades"].([]any)');
        expect (out).toContain ('trades = []any{}');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('non-BaseExchange safeOrder with typed orderDict reads natively via comma-ok without ArrayTyped', () => {
        const out = transpile (makeExchange ('', 'safeOrder', 'trades', 'SomeVenue'));
        expect (out).toContain ('trades, _ = orderDict["trades"].([]any)');
        expect (out).toContain ('trades = []any{}');
        expect (out).not.toContain ('ArrayTyped(');
    });
});
