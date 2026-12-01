import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go row-list producers and extend-literal list members read without ArrayTyped', () => {
    const root = path.join (__dirname, 'files', 'tmp-h98g01', 'ts', 'src');
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type Ev = { markets: any[], other: any[], [key: string]: any };\n' +
        'export type OHLCVC = [ number, number, number, number, number, number, number ];\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeString (o: any, k: any, d: any = undefined): string | undefined { return o; }\n' +
        '    extend (...a: any[]): any { return a; }\n' +
        "    buildOHLCVC (trades: any[], timeframe: string = '1m', since: number = 0, limit: number = 2147483647): OHLCVC[] { return []; }\n" +
        "    buildOther (trades: any[], timeframe: string = '1m'): OHLCVC[] { return []; }\n" +
        '}\n';
    const VENUE =
        "import { Exchange, Dict, Ev } from './base/Exchange.js';\n" +
        'class v extends Exchange {\n' +
        '    candles (trades: any, timeframe: string) {\n' +
        '        const ohlcvc = this.buildOHLCVC (trades as any, timeframe, 0, 2147483647);\n' +
        '        const result: any[] = [];\n' +
        '        const ohlcvcLength = ohlcvc.length;\n' +
        '        for (let i = 0; i < ohlcvcLength; i++) {\n' +
        '            const candle = ohlcvc[i];\n' +
        '            result.push ([ candle[0], candle[1] ]);\n' +
        '        }\n' +
        '        return result;\n' +
        '    }\n' +
        '    otherCandles (trades: any, timeframe: string) {\n' +
        '        const rows = this.buildOther (trades as any, timeframe);\n' +
        '        const result: any[] = [];\n' +
        '        const rowsLength = rows.length;\n' +
        '        for (let i = 0; i < rowsLength; i++) {\n' +
        '            const candle = rows[i];\n' +
        '            result.push ([ candle[0], candle[1] ]);\n' +
        '        }\n' +
        '        return result;\n' +
        '    }\n' +
        '    parseEvent (rawEvent: Dict): Ev {\n' +
        '        const marketsList: any[] = [];\n' +
        "        marketsList.push (this.safeString (rawEvent, 'a'));\n" +
        "        return this.extend ({ 'id': this.safeString (rawEvent, 'id'), 'markets': marketsList, 'info': rawEvent });\n" +
        '    }\n' +
        '    parseMerged (rawEvent: Dict): Ev {\n' +
        '        const marketsList: any[] = [];\n' +
        "        return this.extend ({ 'markets': marketsList }, rawEvent);\n" +
        '    }\n' +
        '    parseHanded (rawEvent: Dict, marketsList: any): Ev {\n' +
        "        return this.extend ({ 'markets': marketsList });\n" +
        '    }\n' +
        '    events (rawEvents: Dict[]) {\n' +
        '        const result: any[] = [];\n' +
        '        for (let di = 0; di < rawEvents.length; di++) {\n' +
        '            const parsedEvent = this.parseEvent (this.extend ({}, rawEvents[di]));\n' +
        '            result.push (parsedEvent);\n' +
        "            const parsedMarkets = parsedEvent['markets'];\n" +
        '            const parsedMarketsLength = parsedMarkets.length;\n' +
        '            for (let mi = 0; mi < parsedMarketsLength; mi++) {\n' +
        "                result.push (this.safeString (parsedMarkets[mi], 'market'));\n" +
        '            }\n' +
        '        }\n' +
        '        return result;\n' +
        '    }\n' +
        '    missingKey (raw: Dict) {\n' +
        '        const parsedEvent = this.parseEvent (raw);\n' +
        "        const parsedMarkets = parsedEvent['other'];\n" +
        '        return parsedMarkets.length;\n' +
        '    }\n' +
        '    merged (raw: Dict) {\n' +
        '        const parsedEvent = this.parseMerged (raw);\n' +
        "        const parsedMarkets = parsedEvent['markets'];\n" +
        '        return parsedMarkets.length;\n' +
        '    }\n' +
        '    handed (raw: Dict) {\n' +
        '        const parsedEvent = this.parseHanded (raw, raw);\n' +
        "        const parsedMarkets = parsedEvent['markets'];\n" +
        '        return parsedMarkets.length;\n' +
        '    }\n' +
        '    written (raw: Dict) {\n' +
        '        const parsedEvent = this.parseEvent (raw);\n' +
        "        parsedEvent['markets'] = this.safeString (raw, 'x');\n" +
        "        const parsedMarkets = parsedEvent['markets'];\n" +
        '        return parsedMarkets.length;\n' +
        '    }\n' +
        '    escaped (raw: Dict) {\n' +
        '        const parsedEvent = this.parseEvent (raw);\n' +
        '        this.extend (parsedEvent);\n' +
        "        const parsedMarkets = parsedEvent['markets'];\n" +
        '        return parsedMarkets.length;\n' +
        '    }\n' +
        '}\n' +
        'export default v;\n';
    let out = '';
    beforeAll (() => {
        fs.mkdirSync (path.join (root, 'base'), { recursive: true });
        fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (root, 'v.ts'), VENUE);
        const t = new Transpiler ({ verbose: false, go: { provenReturnFamilies: [ { names: [ 'BuildOHLCVC' ], type: '[][]any', paramWrap: 'this.ToArray', calls: [] } ] } as any });
        installCcxtGoHooks (t.goTranspiler);
        out = t.transpileGoByPath (path.join (root, 'v.ts')).content;
        if (process.env.H98G01_DUMP) { fs.writeFileSync (process.env.H98G01_DUMP, out); }
    });
    afterAll (() => fs.rmSync (path.join (__dirname, 'files', 'tmp-h98g01'), { recursive: true, force: true }));
    const body = (name: string) => out.substring (out.indexOf (name)).split ('\n}\n')[0];
    test ('a row-list family producer declares a [][]any local and its bounded row read is the index', () => {
        const f = body ('func (this *v) Candles(');
        expect (f).toContain ('var ohlcvc [][]any = this.BuildOHLCVC(trades, timeframe, 0, 2147483647)');
        expect (f).toContain ('var candle []any = ohlcvc[i]');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('a producer outside the row-list family is not a [][]any', () => {
        const f = body ('func (this *v) OtherCandles(');
        expect (f).not.toContain ('[][]any');
        expect (f).not.toContain ('var candle []any = rows[i]');
    });
    test ('the list member of an extend-literal answer is asserted', () => {
        const f = body ('func (this *v) Events(');
        expect (f).toContain ('var parsedMarkets, _ = parsedEvent["markets"].([]any)');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('a key the literal does not hold keeps the wrap', () => {
        expect (body ('func (this *v) MissingKey(')).toContain ('var parsedMarkets []any = ArrayTyped(parsedEvent["other"])');
    });
    test ('an answer merged with another map keeps the wrap', () => {
        expect (body ('func (this *v) Merged(')).toContain ('ArrayTyped(');
        expect (body ('func (this *v) Merged(')).not.toContain ('.([]any)');
    });
    test ('a member that is not a []any local of the producer keeps the wrap', () => {
        expect (body ('func (this *v) Handed(')).toContain ('ArrayTyped(');
        expect (body ('func (this *v) Handed(')).not.toContain ('.([]any)');
    });
    test ('a holder written by key keeps the wrap', () => {
        expect (body ('func (this *v) Written(')).toContain ('var parsedMarkets []any = ArrayTyped(parsedEvent["markets"])');
    });
    test ('a holder handed to another call keeps the wrap', () => {
        expect (body ('func (this *v) Escaped(')).toContain ('var parsedMarkets []any = ArrayTyped(parsedEvent["markets"])');
    });
});
