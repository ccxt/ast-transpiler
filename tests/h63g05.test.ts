import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h63g05: Array.isArray on the row slot of a rest parseOHLCV or parseTrade override fed only by the base loops', () => {
    const LOOPS = [
        '    parseOHLCV (ohlcv: any, market: any = undefined): any { return ohlcv; }',
        '    parseOHLCVs (ohlcvs: any, market: any = undefined): any {',
        '        const results = [];',
        '        for (let i = 0; i < ohlcvs.length; i++) {',
        '            results.push (this.parseOHLCV (ohlcvs[i], market));',
        '        }',
        '        return results;',
        '    }',
        '    parseWsOHLCV (ohlcv: any, market: any = undefined): any { return this.parseOHLCV (ohlcv, market); }',
        '    parseWsOHLCVs (ohlcvs: any, market: any = undefined): any {',
        '        const results = [];',
        '        for (let i = 0; i < ohlcvs.length; i++) {',
        '            results.push (this.parseWsOHLCV (this.safeValue (ohlcvs, i), market));',
        '        }',
        '        return results;',
        '    }',
        '    parseTradingViewOHLCV (ohlcvs: any, market: any = undefined): any { return this.parseOHLCVs (this.other (ohlcvs), market); }',
    ].join ('\n');
    const TRADES = [
        '    parseTrade (trade: any, market: any = undefined): any { return trade; }',
        '    parseWsTrade (trade: any, market: any = undefined): any { return trade; }',
        '    parseTradesHelper (isWs: boolean, trades: any, market: any = undefined): any {',
        '        const results = [];',
        '        for (let i = 0; i < trades.length; i++) {',
        '            if (isWs) {',
        '                results.push (this.parseWsTrade (trades[i], market));',
        '            } else {',
        '                results.push (this.parseTrade (trades[i], market));',
        '            }',
        '        }',
        '        return results;',
        '    }',
        '    parseTrades (trades: any, market: any = undefined): any { return this.parseTradesHelper (false, trades, market); }',
        '    parseWsTrades (trades: any, market: any = undefined): any { return this.parseTradesHelper (true, trades, market); }',
        '    safeOrder (order: any, market: any = undefined): any { return this.parseTrades (this.safeValue (order, \'trades\', []), market); }',
    ].join ('\n');
    const base = (extra: string) => [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeList (a, b, c?): any { return undefined; }',
        '    other (a): any { return a; }',
        LOOPS,
        TRADES,
        extra,
        '}',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, pro = '', baseExtra = ''): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g05-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), base (baseExtra));
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            if (pro !== '') {
                fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\nexport default class ex extends exRest {\n' + pro + '}\n');
            }
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\nexport default class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const ROW = '    override parseOHLCV (ohlcv: any, market: any = undefined): any {\n        if (Array.isArray (ohlcv)) {\n            return 1;\n        }\n        return 2;\n    }\n';
    const feed = (rows: string, extra = '') => '    run (line: string, a: any) {\n        const response = JSON.parse (line);\n        let rows = this.safeList (response, \'data\', []);\n' + extra
        + '        return this.parseOHLCVs (' + rows + ');\n    }\n';
    const NATIVE = 'if _, isArr := ohlcv.([]any); isArr {';
    const HELPER = 'IsArray(ohlcv)';
    test ('decoded rows handed to parseOHLCVs make the row a decoded value', () => {
        const out = print (feed ('rows') + ROW);
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('IsArray(');
    });
    test ('a local rebound to a literal of decoded values, and a decoded list passed in place, are decoded rows', () => {
        expect (print (feed ('rows', '        if (a) {\n            rows = [ this.safeDict (response, \'data\') ];\n        }\n') + ROW)).toContain (NATIVE);
        expect (print (feed ('this.safeList (response, \'data\', [])') + ROW)).toContain (NATIVE);
    });
    test ('nil, a missing key and a map row fail the assertion as the helper does: the negated test keeps the same operand', () => {
        const out = print (feed ('this.safeList (response, \'missing\')') + ROW.replace ('Array.isArray', '!Array.isArray'));
        expect (out).toContain ('if _, isArr := ohlcv.([]any); !isArr {');
    });
    test ('an unproven list, a row built in place, a mutated list or a direct call with an unproven row keeps the helper', () => {
        expect (print (feed ('a') + ROW)).toContain (HELPER);
        expect (print (feed ('[ [ this.other (line) ] ]') + ROW)).toContain (HELPER);
        expect (print (feed ('rows', '        rows.push (a);\n') + ROW)).toContain (HELPER);
        expect (print (feed ('rows', '        rows[0] = a;\n') + ROW)).toContain (HELPER);
        expect (print (feed ('rows', '        rows = a;\n') + ROW)).toContain (HELPER);
        expect (print (feed ('rows', '        this.parseOHLCV (a);\n') + ROW)).toContain (HELPER);
    });
    test ('another feeder of the venue, a method that is no override, or one more base caller keeps the helper', () => {
        expect (print (feed ('rows', '        this.parseTradingViewOHLCV (response);\n') + ROW)).toContain (HELPER);
        expect (print (feed ('rows', '        this.parseWsOHLCVs (rows);\n') + ROW)).toContain (HELPER);
        expect (print (feed ('rows') + ROW.replace ('override ', ''))).toContain (HELPER);
        expect (print (feed ('rows') + ROW, '', '    replay (a) { return this.parseOHLCV (a); }\n')).toContain (HELPER);
        expect (print (feed ('rows') + ROW, '', '    replay (a) { return this.parseOHLCVs (a); }\n')).toContain (HELPER);
    });
    test ('a derived file that reaches the rest parser keeps the helper; one that owns its ws parser does not', () => {
        expect (print (feed ('rows') + ROW, '    handle (a: any) {\n        return this.parseOHLCV (a);\n    }\n')).toContain (HELPER);
        expect (print (feed ('rows') + ROW, '    handle (a: any) {\n        return this.parseWsOHLCVs (a);\n    }\n')).toContain (HELPER);
        expect (print (feed ('rows') + ROW, '    override parseWsOHLCV (ohlcv: any, market: any = undefined): any {\n        return super.parseWsOHLCV (ohlcv, market);\n    }\n')).toContain (HELPER);
        expect (print (feed ('rows') + ROW, '    override parseWsOHLCV (ohlcv: any, market: any = undefined): any {\n        return [ ohlcv ];\n    }\n    handle (a: any) {\n        return this.parseWsOHLCV (a);\n    }\n')).toContain (NATIVE);
    });
    const TRADE = '    override parseTrade (trade: any, market: any = undefined): any {\n        if (Array.isArray (trade)) {\n            return 1;\n        }\n        return 2;\n    }\n';
    const tfeed = (rows: string, extra = '') => '    run (line: string, a: any) {\n        const response = JSON.parse (line);\n        const rows = this.safeList (response, \'data\', []);\n        const reversed = [];\n'
        + '        for (let i = 0; i < rows.length; i++) {\n            reversed.push (this.safeValue (rows, i));\n        }\n' + extra + '        return this.parseTrades (' + rows + ');\n    }\n';
    const TNATIVE = 'if _, isArr := trade.([]any); isArr {';
    const THELPER = 'IsArray(trade)';
    test ('decoded rows handed to parseTrades, also through a list filled by pushes of decoded rows, make the trade a decoded value', () => {
        expect (print (tfeed ('rows') + TRADE)).toContain (TNATIVE);
        const out = print (tfeed ('reversed') + TRADE);
        expect (out).toContain (TNATIVE);
        expect (out).not.toContain ('IsArray(');
        expect (print (tfeed ('reversed') + TRADE.replace ('Array.isArray', '!Array.isArray'))).toContain ('if _, isArr := trade.([]any); !isArr {');
    });
    test ('an unproven push, a pushed literal, an unproven list or a direct unproven call keeps the helper', () => {
        expect (print (tfeed ('reversed', '        reversed.push (a);\n') + TRADE)).toContain (THELPER);
        expect (print (tfeed ('reversed', '        reversed.push ([ line ]);\n') + TRADE)).toContain (THELPER);
        expect (print (tfeed ('reversed', '        reversed.pop ();\n') + TRADE)).toContain (THELPER);
        expect (print (tfeed ('a') + TRADE)).toContain (THELPER);
        expect (print (tfeed ('rows', '        this.parseTrade (a);\n') + TRADE)).toContain (THELPER);
        expect (print (tfeed ('rows', '        this.parseWsTrades (rows);\n') + TRADE)).toContain (THELPER);
    });
    test ('an order that carries built trades in parseOrder, a derived caller, a non-override or one more base caller keeps the helper', () => {
        // goFileHasBuiltOrderTrades checks parseOrder* methods; safeOrder outside parseOrder* stays native
        expect (print (tfeed ('rows', '        this.safeOrder ({ \'trades\': a });\n') + TRADE)).toContain (TNATIVE);
        expect (print (tfeed ('rows') + '    parseOrder (order: any) {\n        return this.safeOrder ({ \'trades\': order });\n    }\n' + TRADE)).toContain (THELPER);
        expect (print (tfeed ('rows', '        this.safeOrder ({ \'trades\': undefined });\n') + TRADE)).toContain (TNATIVE);
        expect (print (tfeed ('rows') + TRADE, '    handle (a: any) {\n        return this.parseTrades (a);\n    }\n')).toContain (THELPER);
        expect (print (tfeed ('rows') + TRADE, '    handle (a: any) {\n        return this.safeOrder ({ \'trades\': a });\n    }\n')).toContain (TNATIVE);
        expect (print (tfeed ('rows') + TRADE, '    parseOrder (order: any) {\n        return this.safeOrder ({ \'trades\': order });\n    }\n')).toContain (THELPER);
        expect (print (tfeed ('rows') + TRADE, '    handle (a: any) {\n        return this.parseWsTrade (a);\n    }\n')).toContain (TNATIVE);
        expect (print (tfeed ('rows') + TRADE.replace ('override ', ''))).toContain (THELPER);
        expect (print (tfeed ('rows') + TRADE, '', '    replay (a) { return this.parseTrade (a); }\n')).toContain (THELPER);
        expect (print (tfeed ('rows') + TRADE, '', '    replay (a) { return this.parseTrades (a); }\n')).toContain (THELPER);
    });
});
