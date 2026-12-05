import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

describe ('go native equality: ws list stream locals and venue *string producers', () => {
    const root = path.join (__dirname, 'files', 'tmp-h97g07', 'ts', 'src');
    const BASE =
        'export class Exchange {\n' +
        '    walletAddress: string = undefined;\n' +
        '    safeStringLower (a, b, c?): string | undefined { return c; }\n' +
        '    safeValue (a, b, c?): any { return c; }\n' +
        '    safeInteger (a, b, c?): number | undefined { return c; }\n' +
        '    filterBySymbolSinceLimit (a, b?, c?, d?, e?): any { return a; }\n' +
        '}\n';
    const VENUE = (body: string) =>
        "import { Exchange } from '../base/Exchange';\n" +
        'type Str = string | undefined;\n' +
        'type int = number;\n' +
        'type Trade = { [key: string]: any };\n' +
        'export class ex extends Exchange {\n' +
        '    async subscribePrivate (channel: string): Promise<any> {\n' +
        '        return channel;\n' +
        '    }\n' + body +
        '}\n';
    const print = (body: string): string => {
        fs.mkdirSync (path.join (root, 'base'), { recursive: true });
        fs.mkdirSync (path.join (root, 'pro'), { recursive: true });
        fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (root, 'pro', 'ex.ts'), VENUE (body));
        const t = new Transpiler ({ verbose: false, go: {} });
        installCcxtGoLocalTypes (t.goTranspiler);
        return t.transpileGoByPath (path.join (root, 'pro', 'ex.ts')).content;
    };
    afterAll (() => fs.rmSync (path.join (__dirname, 'files', 'tmp-h97g07'), { recursive: true, force: true }));

    const STREAM = (decl: string, extra: string) =>
        '    async watchMyTrades (symbol: string): Promise<Trade[]> {\n' +
        '        ' + decl + '\n' + extra +
        '        if (trades === undefined) {\n' +
        "            throw new Error ('trades is required');\n" +
        '        }\n' +
        '        return this.filterBySymbolSinceLimit (trades, symbol, undefined, undefined, true);\n' +
        '    }\n';

    test ('a ws list stream local tests nil natively', () => {
        const out = print (STREAM ('const trades = await this.subscribePrivate (symbol);', ''));
        expect (out).toContain ('var trades ArrayCacheInterface = AsArrayCache(');
        expect (out).toContain ('if trades == nil {');
        expect (out).not.toContain ('IsEqual(trades, nil)');
    });
    test ('a rebound stream local keeps the helper', () => {
        const out = print (STREAM ('let trades = await this.subscribePrivate (symbol);', "        trades = this.safeValue (trades, 'rows');\n"));
        expect (out).not.toContain ('ArrayCacheInterface');
        expect (out).toContain ('IsEqual(trades, nil)');
    });
    test ('a stream value held by a parameter keeps the helper', () => {
        const out = print (
            '    checkTrades (trades: any, symbol: string): any {\n' +
            '        if (trades === undefined) {\n' +
            "            throw new Error ('trades is required');\n" +
            '        }\n' +
            '        return this.filterBySymbolSinceLimit (trades, symbol, undefined, undefined, true);\n' +
            '    }\n'
        );
        expect (out).not.toContain ('ArrayCacheInterface');
        expect (out).toContain ('IsEqual(trades, nil)');
    });

    const WALLET = (name: string) =>
        '    ' + name + ' (): Str {\n' +
        '        if (this.walletAddress !== undefined) {\n' +
        '            return this.walletAddress.toLowerCase ();\n' +
        '        }\n' +
        '        return undefined;\n' +
        '    }\n' +
        '    isMine (row: any): boolean {\n' +
        '        const mine = this.' + name + ' ();\n' +
        "        const trader = this.safeStringLower (row, 'trader');\n" +
        '        return trader === mine;\n' +
        '    }\n';

    test ('a *string family producer compares two pointers natively', () => {
        const out = print (WALLET ('walletAddressOrUndefined'));
        expect (out).toContain ('WalletAddressOrUndefined() *string {');
        expect (out).toContain ('var mine *string = this.WalletAddressOrUndefined()');
        expect (out).toContain ('trader == mine || (trader != nil && mine != nil && *trader == *mine)');
        expect (out).not.toContain ('IsEqual(trader');
    });
    const LEG = (decl: string) =>
        '    isWinner (raw: any, label: string, i: number): boolean {\n' +
        "        const winning = this.safeInteger (raw, 'winningOutcomeIndex');\n" +
        '        ' + decl + '\n' +
        "        if (label === 'no') {\n" +
        '            legIndex = 1;\n' +
        '        }\n' +
        '        return legIndex === winning;\n' +
        '    }\n';
    test ('an int local against a *int64 local compares under the nil guard', () => {
        const out = print (LEG ('let legIndex: int = 0;'));
        expect (out).toContain ('var legIndex int = 0');
        expect (out).toContain ('(winning != nil && *winning == int64(legIndex))');
        expect (out).not.toContain ('IsEqual(legIndex');
    });
    test ('an inferred int local against a *int64 local keeps the helper', () => {
        const out = print (LEG ('let legIndex = 0;'));
        expect (out).not.toContain ('int64(legIndex)');
    });
    test ('a boxed local against a *int64 local keeps the helper', () => {
        const out = print (LEG ("let legIndex: any = this.safeValue (raw, 'leg');"));
        expect (out).not.toContain ('int64(legIndex)');
        expect (out).toContain ('IsEqual(legIndex, winning)');
    });
    test ('a producer outside the family keeps its box and the helper', () => {
        const out = print (WALLET ('otherAddressOrUndefined'));
        expect (out).toContain ('OtherAddressOrUndefined() any {');
        expect (out).toContain ('IsEqual(trader, mine)');
    });
});
