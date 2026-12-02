import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('go: H103-G05 REST GetArrayLength and GetValue native typing', () => {
    const transpileFiles = (files: { [rel: string]: string }, entry: string, extraConfig: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h103g05-'));
        try {
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (tmp, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t: any = new Transpiler ({ verbose: false, go: Object.assign ({ parser: { NUM_LINES_END_FILE: 0 }, asyncMethodSuffix: 'Async', asyncSuffixExemptPaths: [ '(^|/)ts/src/abstract/' ] }, extraConfig) } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (tmp, entry)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseTypes = [
        'export type Dict = { [key: string]: any };',
        'export type List = any[];',
        'export type NullableList = List | undefined;',
        'export type Str = string | undefined;',
        'export type Strings = string[] | undefined;',
        'export interface Account { id?: Str; info: any; }',
        'export interface Transaction { info: any; }',
        'export interface Market { id?: Str; }',
        'export interface LeverageTier { info: any; }',
    ].join ('\n') + '\n';

    const baseExchange = [
        'import { Dict, List, Str, Strings, Account, Market, LeverageTier } from "./types.js";',
        'export class Exchange {',
        '    options: Dict = {};',
        '    request (path: string, api: any = "public", method: string = "GET", params: any = {}): Promise<any> { return undefined; }',
        '    safeDict (o: any, k: any, d?: Dict): Dict { return o; }',
        '    safeList (o: any, k: any, d?: List): List { return o; }',
        '    safeString (o: any, k: any, d?: Str): Str { return undefined; }',
        '    indexBy (l: any, k: any): Dict { return {}; }',
        '    inArray (v: any, a: any): boolean { return false; }',
        '    toArray (v: any): List { return []; }',
        '    json (v: any): string { return ""; }',
        '    sign (path: string, api: any = "public", method: string = "GET", params: any = {}): Dict { return {}; }',
        '    fetch2 (): Dict { return this.sign ("", "public", "GET", {}); }',
        '    async fetchAccounts (): Promise<Account[]> { return []; }',
        '    parseMarketLeverageTiers (info: any, market: Market = undefined): LeverageTier[] { return []; }',
        '    parseLeverageTiers (r: any): Dict { this.parseMarketLeverageTiers (r); return { "a": this.parseMarketLeverageTiers (r) }; }',
        '    parseDepositWithdrawFees (response: any, codes: Strings = undefined, currencyIdKey: Str = undefined): Dict { return {}; }',
        '}',
    ].join ('\n') + '\n';

    const makeAbstract = (methods: string) => [
        'import { Dict, List } from "../base/types.js";',
        'import { Exchange as _Exchange } from "../base/Exchange.js";',
        'abstract class Exchange extends _Exchange {',
        methods,
        '}',
        'export default Exchange;',
    ].join ('\n') + '\n';

    test ('positive: guarded accounts[0] under else if (length > 0) reads slice natively', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict } from "./base/types.js";',
            'export default class okx extends Exchange {',
            '    async fetchPositionMode (): Promise<Dict> {',
            '        const accounts = await this.fetchAccounts ();',
            '        const length = accounts.length;',
            '        let selectedAccount: Dict;',
            '        if (length > 1) {',
            '            selectedAccount = this.safeDict (accounts, 0);',
            '        } else if (length > 0) {',
            '            selectedAccount = accounts[0];',
            '        }',
            '        return this.safeDict (selectedAccount, "info");',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/okx.ts': venue,
        }, 'ts/src/okx.ts', { asyncStructRowListCallees: { FetchAccounts: '[]Account' } });
        expect (out).toContain ('selectedAccount = accounts[0]');
        expect (out).not.toContain ('GetValue(accounts');
    });

    test ('negative: unguarded accounts[0] keeps GetValue', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict } from "./base/types.js";',
            'export default class okx extends Exchange {',
            '    async fetchPositionMode (): Promise<Dict> {',
            '        const accounts = await this.fetchAccounts ();',
            '        const length = accounts.length;',
            '        let selectedAccount: Dict;',
            '        if (length > 1) {',
            '            selectedAccount = this.safeDict (accounts, 0);',
            '        } else {',
            '            selectedAccount = accounts[0];',
            '        }',
            '        return this.safeDict (selectedAccount, "info");',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/okx.ts': venue,
        }, 'ts/src/okx.ts', { asyncStructRowListCallees: { FetchAccounts: '[]Account' } });
        expect (out).toContain ('GetValue(accounts, 0)');
    });

    test ('positive: backpack batchParams ternary types []any and GenerateBatchPayload uses len(params)', () => {
        const venue = [
            'import Exchange from "./abstract/backpack.js";',
            'import { Dict, List } from "./base/types.js";',
            'export default class backpack extends Exchange {',
            '    override sign (path: string, api: any = "public", method: string = "GET", params: any = {}): Dict {',
            '        const sortedParams: any = Array.isArray (params) ? params : params;',
            '        const batchParams: List = Array.isArray (sortedParams) ? sortedParams : [];',
            '        const payload = this.generateBatchPayload (batchParams);',
            '        return { "body": payload };',
            '    }',
            '    generateBatchPayload (params: any[]): string {',
            '        const paramsLength = params.length;',
            '        let out = "";',
            '        for (let i = 0; i < paramsLength; i++) {',
            '            const o = this.safeDict (params, i, {});',
            '            out += this.safeString (o, "id", "");',
            '        }',
            '        return out;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/backpack.ts': makeAbstract (''),
            'ts/src/backpack.ts': venue,
        }, 'ts/src/backpack.ts');
        expect (out).toContain ('var batchParams []any');
        expect (out).toContain ('if sortedParamsList, isArr := sortedParams.([]any); isArr {');
        expect (out).toContain ('GenerateBatchPayload(params []any)');
        expect (out).toContain ('len(params)');
        expect (out).not.toContain ('GetArrayLength(');
    });

    test ('negative: colliding sortedParamsList identifier keeps var batchParams any', () => {
        const venue = [
            'import Exchange from "./abstract/backpack.js";',
            'import { Dict, List } from "./base/types.js";',
            'export default class backpack extends Exchange {',
            '    override sign (path: string, api: any = "public", method: string = "GET", params: any = {}): Dict {',
            '        const sortedParams: any = params;',
            '        const sortedParamsList = 1;',
            '        const batchParams: List = Array.isArray (sortedParams) ? sortedParams : [];',
            '        return { "a": batchParams, "b": sortedParamsList };',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/backpack.ts': makeAbstract (''),
            'ts/src/backpack.ts': venue,
        }, 'ts/src/backpack.ts');
        expect (out).toContain ('var batchParams any');
    });

    test ('positive: backpack fetchSecurities caches and returns []any, fetchMarkets uses len(securities) and securities[i]', () => {
        const absApi = makeAbstract ('    publicGetApiV1Securities (params = {}): Promise<List> { return this.request ("securities", [ "public" ], "GET", params); }');
        const goApi = 'package ccxt\nfunc (this *Backpack) PublicGetApiV1Securities(args ...any) <-chan EndpointResult[[]any] {\n\treturn nil\n}\n';
        const venue = [
            'import Exchange from "./abstract/backpack.js";',
            'import { Dict } from "./base/types.js";',
            'export default class backpack extends Exchange {',
            '    async fetchSecurities (params: Dict = {}): Promise<Dict[]> {',
            '        const response = await this.publicGetApiV1Securities (params);',
            '        this.options["securities"] = response;',
            '        return response;',
            '    }',
            '    async fetchMarkets (includeRfq: boolean): Promise<Dict[]> {',
            '        let securities: Dict[] = [];',
            '        if (includeRfq) {',
            '            securities = await this.fetchSecurities ();',
            '        }',
            '        const securityById = this.indexBy (securities, "asset");',
            '        const out: Dict[] = [];',
            '        for (let i = 0; i < securities.length; i++) {',
            '            const security = securities[i];',
            '            out.push ({ "asset": this.safeString (security, "asset"), "security": security, "m": securityById });',
            '        }',
            '        return out;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/backpack.ts': absApi,
            'go/v4/backpack_api.go': goApi,
            'ts/src/backpack.ts': venue,
        }, 'ts/src/backpack.ts', { asyncListCallees: [ 'Backpack.FetchSecurities' ] });
        expect (out).toContain ('var response []any = responseRecv.Value');
        expect (out).toContain ('var securities []any = []any{}');
        expect (out).toContain ('len(securities)');
        expect (out).toContain ('securities[i]');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('GetValue(');
        expect (out).not.toContain ('ArrayTyped(');
    });

    test ('positive: binance rawFetchMarkets NullableList with list fallback uses comma-ok and len(rawFetchMarkets)', () => {
        const venue = [
            'import Exchange from "./abstract/binance.js";',
            'import { List, NullableList } from "./base/types.js";',
            'export default class binance extends Exchange {',
            '    fetchMarkets (): List {',
            '        let rawFetchMarkets: NullableList = undefined;',
            '        const defaultTypes = [ "spot", "linear", "inverse" ];',
            '        const fetchMarketsOptions = this.safeDict (this.options, "fetchMarkets");',
            '        if (fetchMarketsOptions !== undefined) {',
            '            rawFetchMarkets = this.safeList (fetchMarketsOptions, "types", defaultTypes);',
            '        } else {',
            '            rawFetchMarkets = this.safeList (this.options, "fetchMarkets", defaultTypes);',
            '        }',
            '        let appendOption = false;',
            '        if (!this.inArray ("option", rawFetchMarkets)) {',
            '            appendOption = true;',
            '        }',
            '        const out: List = appendOption ? [ "option" ] : [];',
            '        for (let i = 0; i < rawFetchMarkets.length; i++) {',
            '            out.push (this.safeString (rawFetchMarkets, i));',
            '        }',
            '        return out;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/binance.ts': makeAbstract (''),
            'ts/src/binance.ts': venue,
        }, 'ts/src/binance.ts');
        expect (out).toContain ('var rawFetchMarkets []any = nil');
        expect (out).toContain ('rawFetchMarkets, _ = fetchMarketsOptions["types"].([]any)');
        expect (out).toContain ('rawFetchMarkets, _ = this.Options["fetchMarkets"].([]any)');
        expect (out).toContain ('len(rawFetchMarkets)');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('ListTyped(');
        expect (out).not.toContain ('ArrayTyped(');
        expect (out).not.toContain ('SafeListSlice(');
    });

    test ('positive: bitfinex ParseTransactionRow types transaction []any with raw json holder and loop-bounded row', () => {
        const absApi = makeAbstract ('    privatePostAuthWWithdraw (params = {}): Promise<List> { return this.request ("w", [ "private" ], "POST", params); }\n    privatePostAuthRMovements (params = {}): Promise<List> { return this.request ("m", [ "private" ], "POST", params); }');
        const goApi = 'package ccxt\nfunc (this *Bitfinex) PrivatePostAuthWWithdraw(args ...any) <-chan EndpointResult[[]any] {\n\treturn nil\n}\nfunc (this *Bitfinex) PrivatePostAuthRMovements(args ...any) <-chan EndpointResult[[]any] {\n\treturn nil\n}\n';
        const venue = [
            'import Exchange from "./abstract/bitfinex.js";',
            'import { List, Transaction } from "./base/types.js";',
            'export default class bitfinex extends Exchange {',
            '    parseTransactionRow (transaction: List): Transaction {',
            '        const transactionLength = transaction.length;',
            '        return { "info": transactionLength };',
            '    }',
            '    async fetchDepositsWithdrawals (): Promise<Transaction[]> {',
            '        const movements = await this.privatePostAuthRMovements ({});',
            '        let response: List = [];',
            '        response = this.toArray (movements);',
            '        const result: Transaction[] = [];',
            '        for (let i = 0; i < response.length; i++) {',
            '            const row: List = this.safeList (response, i, []);',
            '            result.push (this.parseTransactionRow (row));',
            '        }',
            '        return result;',
            '    }',
            '    async withdraw (): Promise<Transaction> {',
            '        const response = await this.privatePostAuthWWithdraw ({});',
            '        const statusMessage = this.safeString (response, 0);',
            '        if (statusMessage === "error") {',
            '            const fb = this.json (response);',
            '            throw new Error (fb);',
            '        }',
            '        return this.parseTransactionRow (response);',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/bitfinex.ts': absApi,
            'go/v4/bitfinex_api.go': goApi,
            'ts/src/bitfinex.ts': venue,
        }, 'ts/src/bitfinex.ts');
        expect (out).toContain ('ParseTransactionRow(transaction []any)');
        expect (out).toContain ('len(transaction)');
        expect (out).toContain ('this.Json(responseRecv.Raw)');
        expect (out).toContain ('row, _ = response[i].([]any)');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('SafeListSlice(');
    });

    test ('positive: okx parseMarketLeverageTiers and parseDepositWithdrawFees with Array.isArray bind typed slice', () => {
        const absApi = makeAbstract ('    publicGetPublicPositionTiers (params = {}): Promise<Dict> { return this.request ("t", [ "public" ], "GET", params); }\n    privateGetAssetCurrencies (params = {}): Promise<Dict> { return this.request ("c", [ "private" ], "GET", params); }');
        const goApi = 'package ccxt\nfunc (this *Okx) PublicGetPublicPositionTiers(args ...any) <-chan EndpointResult[map[string]any] {\n\treturn nil\n}\nfunc (this *Okx) PrivateGetAssetCurrencies(args ...any) <-chan EndpointResult[map[string]any] {\n\treturn nil\n}\n';
        const venue = [
            'import Exchange from "./abstract/okx.js";',
            'import { Dict, List, LeverageTier, Market, Strings, Str } from "./base/types.js";',
            'export default class okx extends Exchange {',
            '    async fetchMarketLeverageTiers (market: Market): Promise<LeverageTier[]> {',
            '        const response = await this.publicGetPublicPositionTiers ({});',
            '        const data = this.safeList (response, "data", []);',
            '        return this.parseMarketLeverageTiers (data, market);',
            '    }',
            '    override parseMarketLeverageTiers (info: any, market: Market = undefined): LeverageTier[] {',
            '        const tiers: List = [];',
            '        if (Array.isArray (info)) {',
            '            for (let i = 0; i < info.length; i++) {',
            '                const tier = this.safeDict (info, i);',
            '                tiers.push ({ "info": tier });',
            '            }',
            '        }',
            '        return tiers as LeverageTier[];',
            '    }',
            '    async fetchDepositWithdrawFees (codes: Strings): Promise<Dict> {',
            '        const response = await this.privateGetAssetCurrencies ({});',
            '        const data = this.safeList (response, "data");',
            '        return this.parseDepositWithdrawFees (data, codes);',
            '    }',
            '    override parseDepositWithdrawFees (response: any, codes: Strings = undefined, currencyIdKey: Str = undefined): Dict {',
            '        const out: Dict = {};',
            '        if (Array.isArray (response)) {',
            '            for (let i = 0; i < response.length; i++) {',
            '                const feeInfo = this.safeDict (response, i);',
            '                out["k"] = feeInfo;',
            '            }',
            '        }',
            '        return out;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/okx.ts': absApi,
            'ts/src/abstract/okxus.ts': 'import _okx from "../okx.js";\nabstract class okx extends _okx {}\nexport default okx;\n',
            'go/v4/okx_api.go': goApi,
            'ts/src/okx.ts': venue,
        }, 'ts/src/okx.ts');
        // H103-G06 types ParseMarketLeverageTiers param `info` natively as `[]any`, eliminating the comma-ok assertion
        expect (out).toContain ('ParseMarketLeverageTiers(info []any, optionalArgs ...any)');
        expect (out).toContain ('len(info)');
        expect (out).toContain ('if responseList, isArr := response.([]any); isArr {');
        expect (out).toContain ('len(responseList)');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('IsArray(');
    });

    test ('negative: const row = awaitedList[0] declaration is left for struct-row passes', () => {
        const venue = [
            'import Exchange from "./abstract/hyper.js";',
            'import { Account } from "./base/types.js";',
            'export default class hyper extends Exchange {',
            '    async createOne (): Promise<Account> {',
            '        const accounts = await this.fetchAccounts ();',
            '        const accountsLength = accounts.length;',
            '        if (accountsLength === 0) {',
            '            return { "info": {} };',
            '        }',
            '        const first = accounts[0];',
            '        return first;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({
            'ts/src/base/types.ts': baseTypes,
            'ts/src/base/Exchange.ts': baseExchange,
            'ts/src/abstract/hyper.ts': makeAbstract (''),
            'ts/src/hyper.ts': venue,
        }, 'ts/src/hyper.ts');
        expect (out).toContain ('GetValue(accounts, 0)');
    });
});
