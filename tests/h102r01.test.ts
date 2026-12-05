import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: typed WS List channel eliminates into_opt_list on watchPublicMultiple', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export type Strings = string[] | undefined;\n' +
        'export interface Ticker { symbol?: string; }\n' +
        'export type Tickers = Dict;\n' +

        'export class Exchange {\n' +
        '    async watch (url: any, hash: any, msg?: any, sub?: any, s?: any): Promise<any> { return undefined; }\n' +
        '    async watchMultiple (url: any, hashes: any, msg?: any, subs?: any, s?: any): Promise<any> { return undefined; }\n' +
        '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
        '    safeValue (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeList (o: any, k: any, d?: any): any[] { return []; }\n' +
        '    filterByArray (o: any, k: any, v?: any, indexed?: boolean): any { return {}; }\n' +
        '    marketSymbols (s?: any, t?: any, r?: any): string[] { return []; }\n' +
        '    cleanUnsubscription (client: any, subHash: string, unsubHash: string) {}\n' +
        '}\n';
    const REST =
        "import { Exchange } from './base/Exchange.js';\n" +
        'export default class demo extends Exchange {}\n';
    const makePro = (opts: { badBidAskValue?: boolean; dropBidAskResolve?: boolean; extraValueWatcher?: boolean; unguardedUnsub?: boolean } = {}) =>
        "import demoRest from '../demo.js';\n" +
        "import Client from '../base/ws/Client.js';\n" +
        "import { Dict, List, Strings, Ticker, Tickers } from '../base/Exchange.js';\n" +
        'export default class demo extends demoRest {\n' +
        '    async watchPublicMultiple (methodName: string, channelName: string, symbols: string[], params: Dict = {}): Promise<Ticker[]> {\n' +
        '        const messageHashes = [ methodName ];\n' +
        '        return await this.watchMultiple ("wss://example", messageHashes, params, messageHashes);\n' +
        '    }\n' +
        '    async watchTickers (symbols: Strings = undefined, params: Dict = {}): Promise<Tickers> {\n' +
        '        const symbolsNormalized: Strings = this.marketSymbols (symbols, undefined, false);\n' +
        '        const channel = "ticker24h";\n' +
        '        const tickers = await this.watchPublicMultiple (channel, channel, symbolsNormalized, params);\n' +
        '        return this.filterByArray (tickers, "symbol", symbolsNormalized);\n' +
        '    }\n' +
        '    async watchBidsAsks (symbols: Strings = undefined, params: Dict = {}): Promise<Tickers> {\n' +
        '        const symbolsNormalized: Strings = this.marketSymbols (symbols, undefined, false);\n' +
        '        const channel = "ticker24h";\n' +
        '        const tickers = await this.watchPublicMultiple ("bidask", channel, symbolsNormalized, params);\n' +
        '        return this.filterByArray (tickers, "symbol", symbolsNormalized);\n' +
        '    }\n' +
        (opts.extraValueWatcher
            ? '    async watchRawBidAsk (): Promise<any> { return await this.watch ("wss://example", "bidask", {}, "bidask"); }\n'
            : '') +
        '    handleTicker (client: Client, message: Dict) {\n' +
        '        this.handleBidAsk (client, message);\n' +
        '        const event = this.safeString (message, "event");\n' +
        '        const result: List = [];\n' +
        '        result.push (message);\n' +
        '        client.resolve (result, event);\n' +
        '    }\n' +
        '    handleBidAsk (client: Client, message: Dict) {\n' +
        '        const event = "bidask";\n' +
        (opts.badBidAskValue
            ? '        const result: Dict = {};\n        client.resolve (result, event);\n'
            : (opts.dropBidAskResolve
                ? ''
                : '        const result: List = [];\n        result.push (message);\n        client.resolve (result, event);\n')) +
        '    }\n' +
        '    handleUnsubscriptionStatus (client: Client, message: Dict) {\n' +
        '        const keys = Object.keys (client.subscriptions);\n' +
        '        for (let i = 0; i < keys.length; i++) {\n' +
        '            const key = keys[i];\n' +
        (opts.unguardedUnsub ? '' : '            if (!key.startsWith ("unsubscribe:")) { continue; }\n') +
        '            this.cleanUnsubscription (client, key, key);\n' +
        '        }\n' +
        '    }\n' +
        '    handleMessage (client: Client, message: Dict) {\n' +
        '        const eventMethods: Dict = { "ticker24h": this.handleTicker };\n' +
        '        const event = this.safeString (message, "event");\n' +
        '        let method = this.safeValue (eventMethods, event);\n' +
        '        if (method !== undefined) {\n' +
        '            method.call (this, client, message);\n' +
        '            return;\n' +
        '        }\n' +
        '        const actionMethods: Dict = { "unsub": this.handleUnsubscriptionStatus };\n' +
        '        const action = this.safeString (message, "action");\n' +
        '        method = this.safeValue (actionMethods, action);\n' +
        '        if (method !== undefined) {\n' +
        '            method.call (this, client, message);\n' +
        '        }\n' +
        '    }\n' +
        '}\n';
    const transpile = (proSrc: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h102r01-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base', 'ws'), { recursive: true });
            fs.mkdirSync (path.join (root, 'pro'), { recursive: true });
            fs.writeFileSync (path.join (root, 'base', 'ws', 'Client.ts'), 'export default class Client {\n    subscriptions: any = {};\n    resolve (value: any, hash?: string): any { return value; }\n}\n');
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'demo.ts'), REST);
            const proFile = path.join (root, 'pro', 'demo.ts');
            fs.writeFileSync (proFile, proSrc);
            const t = new Transpiler ({ verbose: false, rust: {} });
            return t.transpileRustByPath (proFile).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };
    test ('positive: watchPublicMultiple uses watch_multiple_list + resolve_list with zero into_opt_list', () => {
        const out = transpile (makePro ());
        expect (out).toContain ('-> crate::value::List');
        expect (out).toContain ('self.watch_multiple_list(');
        expect (out).toContain ('client.resolve_list(result, event.as_deref())');
        expect (out).toContain ('client.resolve_list(result, event.as_str())');
        expect (out).not.toContain ('into_opt_list');
        expect (out).not.toContain ('into_list');
    });
    test ('negative: Dict resolve on one hash stays on Value channel', () => {
        const out = transpile (makePro ({ badBidAskValue: true }));
        expect (out).not.toContain ('watch_multiple_list');
        expect (out).not.toContain ('resolve_list');
    });
    test ('negative: missing resolve for one awaited hash stays on Value channel', () => {
        const out = transpile (makePro ({ dropBidAskResolve: true }));
        expect (out).not.toContain ('watch_multiple_list');
        expect (out).not.toContain ('resolve_list');
    });
    test ('negative: another watch awaiting the same hash stays on Value channel', () => {
        const out = transpile (makePro ({ extraValueWatcher: true }));
        expect (out).not.toContain ('watch_multiple_list');
        expect (out).not.toContain ('resolve_list');
    });
    test ('negative: unguarded cleanUnsubscription key stays on Value channel', () => {
        const out = transpile (makePro ({ unguardedUnsub: true }));
        expect (out).not.toContain ('watch_multiple_list');
        expect (out).not.toContain ('resolve_list');
    });
});
