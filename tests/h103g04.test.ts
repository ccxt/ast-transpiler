import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h103g04: Go native Market returns, int64 throw-guard params, and LighterSigner nil compare', () => {
    const print = (venueSource: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h103g04-'));
        const prevCwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            const baseFile = path.join (dir, 'ts', 'src', 'base', 'Exchange.ts');
            const venueFile = path.join (dir, 'ts', 'src', 'venue.ts');
            fs.writeFileSync (baseFile, [
                'export type Str = string | undefined;',
                'export type Int = number | undefined;',
                'export type int = number;',
                'export type Dict = { [key: string]: any };',
                'export interface MarketInterface { id?: string; symbol?: string; }',
                'export type Market = MarketInterface | undefined;',
                'export class ArgumentsRequired extends Error {}',
                'export class Exchange {',
                '    id: string = "";',
                '    options: Dict = {};',
                '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return d; }',
                '    safeString (o: any, k: any, d: Str = undefined): Str { return d; }',
                '    safeMarket (id: Str, m: Market = undefined): MarketInterface { return {}; }',
                '    parseToInt (n: any): int { return 0; }',
                '    lighterCreateClient (signer: any, chainId: any, pk: any, k: any, a: any): any { return signer; }',
                '}',
            ].join ('\n') + '\n');
            fs.writeFileSync (venueFile, [
                "import { Exchange, Str, Int, int, Dict, Market, MarketInterface, ArgumentsRequired } from './base/Exchange';",
                'export default class venue extends Exchange {',
                venueSource,
                '}',
            ].join ('\n') + '\n');
            process.chdir (dir);
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (venueFile).content;
        } finally {
            process.chdir (prevCwd);
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };

    test ('closed Market / MarketInterface helpers return map[string]any and compare natively with nil', () => {
        const out = print ([
            '    findMarketByAltnameOrId (id: Str): MarketInterface {',
            "        const marketsByAltname = this.safeDict (this.options, 'marketsByAltname', {});",
            '        if ((id !== undefined) && (id in marketsByAltname)) {',
            '            const found = this.safeDict (marketsByAltname, id);',
            '            if (found !== undefined) { return found as MarketInterface; }',
            '        }',
            '        return this.safeMarket (id);',
            '    }',
            '    getDelistedMarketById (id: Str): Market {',
            '        if (id === undefined) { return undefined; }',
            "        const delisted = this.safeDict (this.options, 'delisted', {});",
            '        const cached = this.safeDict (delisted, id);',
            '        if (cached !== undefined) { return cached as MarketInterface; }',
            "        const m: Dict = { 'symbol': id };",
            '        return m as MarketInterface;',
            '    }',
            '    resolveMarketByAltnameOrId (marketId: Str, market: Market = undefined): Market {',
            '        const foundMarket = this.findMarketByAltnameOrId (marketId);',
            '        if (foundMarket !== undefined) { return foundMarket; }',
            '        if (marketId !== undefined) { return this.getDelistedMarketById (marketId); }',
            '        return market;',
            '    }',
            '    parseOrder (order: Dict, market: Market = undefined): Dict {',
            "        const marketId = this.safeString (order, 'pair');",
            '        const marketResolved = this.resolveMarketByAltnameOrId (marketId, market);',
            '        let sym: Str = undefined;',
            "        if (marketResolved !== undefined) { sym = this.safeString (marketResolved, 'symbol'); }",
            "        return { 'symbol': sym };",
            '    }',
        ].join ('\n'));
        expect (out).toContain ('FindMarketByAltnameOrId(id *string) map[string]any');
        expect (out).toContain ('GetDelistedMarketById(id *string) map[string]any');
        expect (out).toContain ('ResolveMarketByAltnameOrId(marketId *string, optionalArgs ...any) map[string]any');
        expect (out).not.toContain ('IsEqual(foundMarket');
        expect (out).not.toContain ('IsEqual(marketResolved');
    });

    test ('negative: Market helper passed directly into an any sink keeps any return', () => {
        const out = print ([
            '    sink (x: any): any { return x; }',
            '    getDelisted (id: Str): Market {',
            '        if (id === undefined) { return undefined; }',
            '        return this.safeMarket (id);',
            '    }',
            '    caller (id: Str): any { return this.sink (this.getDelisted (id)); }',
        ].join ('\n'));
        expect (out).toContain ('GetDelisted(id any) any');
    });

    test ('async int64 params with || throw guard emit native int64 and no IsEqual', () => {
        const out = print ([
            '    async fetchNonce (accountIndex: Int, apiKeyIndex: Int): Promise<Int> {',
            '        if ((accountIndex === undefined) || (apiKeyIndex === undefined)) {',
            "            throw new ArgumentsRequired ('missing');",
            '        }',
            '        return accountIndex;',
            '    }',
            '    async caller (): Promise<Int> {',
            '        const a = this.parseToInt (1);',
            '        const b = this.parseToInt (2);',
            '        return await this.fetchNonce (a, b);',
            '    }',
        ].join ('\n'));
        expect (out).toContain ('FetchNonce(accountIndex int64, apiKeyIndex int64)');
        expect (out).not.toContain ('IsEqual(accountIndex');
        expect (out).not.toContain ('IsEqual(apiKeyIndex');
    });

    test ('negative: async param with non-throw optional branch keeps any', () => {
        const out = print ([
            '    async maybeNonce (accountIndex: Int): Promise<Int> {',
            '        if (accountIndex !== undefined) { return accountIndex; }',
            '        return 0;',
            '    }',
            '    async caller (): Promise<Int> {',
            '        const a = this.parseToInt (1);',
            '        return await this.maybeNonce (a);',
            '    }',
        ].join ('\n'));
        expect (out).toContain ('MaybeNonce(accountIndex any)');
    });

    test ('LighterCreateClient types LighterSigner and loadAccount local compares nil natively', () => {
        const out = print ([
            '    async loadAccount (id: string): Promise<any> { return this.lighterCreateClient (undefined, 1, id, 1, 1); }',
            '    async preLoad (): Promise<boolean> {',
            "        const signer = await this.loadAccount ('k');",
            '        const loaded: boolean = (signer !== undefined);',
            '        return loaded;',
            '    }',
            '    async otherAsync (): Promise<any> { return undefined; }',
            '    async negCheck (): Promise<boolean> {',
            '        const x = await this.otherAsync ();',
            '        return (x !== undefined);',
            '    }',
        ].join ('\n'));
        expect (out).toContain ('var loaded bool = (signer != nil)');
        expect (out).not.toContain ('IsEqual(signer');
        expect (out).toContain ('IsEqual(x, nil)');
    });

    test ('[int, Dict] venue-pair slot 0 (destructured and holder-indexed) proves int64 async param', () => {
        const out = print ([
            '    handleApiKeyIndex (params: Dict): [int, Dict] {',
            '        return [ 4, params ];',
            '    }',
            '    async fetchNonce (accountIndex: Int, apiKeyIndex: Int): Promise<Int> {',
            '        if ((accountIndex === undefined) || (apiKeyIndex === undefined)) {',
            "            throw new ArgumentsRequired ('missing');",
            '        }',
            '        return accountIndex;',
            '    }',
            '    async callerA (params: Dict): Promise<Int> {',
            '        const [ apiKeyIndex, nextParams ] = this.handleApiKeyIndex (params);',
            '        const accountIndex = this.parseToInt (1);',
            '        if (nextParams !== undefined) { return await this.fetchNonce (accountIndex, apiKeyIndex); }',
            '        return 0;',
            '    }',
            '    async callerB (params: Dict): Promise<Int> {',
            '        const pair = this.handleApiKeyIndex (params);',
            '        const apiKeyIndex: int = pair[0];',
            '        const accountIndex = this.parseToInt (2);',
            '        return await this.fetchNonce (accountIndex, apiKeyIndex);',
            '    }',
        ].join ('\n'));
        expect (out).toContain ('FetchNonce(accountIndex int64, apiKeyIndex int64)');
        expect (out).not.toContain ('IsEqual(accountIndex');
        expect (out).not.toContain ('IsEqual(apiKeyIndex');
        expect (out).toContain ('if false {');
        expect (out).not.toContain ('(false) || (false)');
    });
});
