import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('go list-only override slice parameters (H103-G06)', () => {
    const BASE = 'export type Dict = { [key: string]: any };\n'
        + 'export type List = any[];\n'
        + 'class Exchange {\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return o[k]; }\n'
        + '    safeDict (o: any, k: any, d: any = undefined): any { return o[k]; }\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return o[k]; }\n'
        + '    parseJson (s: any): any { return s; }\n'
        + '    parseMarketLeverageTiers (info: any, market: any = undefined): any[] { return []; }\n'
        + '    parseLeverageTiers (response: any, symbols: any = undefined, marketIdKey: any = undefined): Dict { return {}; }\n'
        + '    parseOrderBook (orderbook: object | undefined, symbol: any): Dict { return {}; }\n'
        + '}\nexport default Exchange;\n';

    const print = (body: string, extraFiles: { [rel: string]: string } = {}): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h103g06-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
            const file = path.join (dir, 'ts', 'src', 'venue.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, List } from \'./base/Exchange.js\';\n' + body);
            for (const [ rel, content ] of Object.entries (extraFiles)) {
                const full = path.join (dir, 'ts', 'src', rel);
                fs.mkdirSync (path.dirname (full), { 'recursive': true });
                fs.writeFileSync (full, content);
            }
            const transpiler: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
            installCcxtGoHooks (transpiler.goTranspiler);
            return transpiler.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };

    test ('positive: parseMarketLeverageTiers override with []any callers types info []any and uses len(info)', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchTiers (response: Dict) {\n'
            + '        const data = this.safeList (response, \'data\', []);\n'
            + '        return this.parseMarketLeverageTiers (data);\n'
            + '    }\n'
            + '    override parseMarketLeverageTiers (info: any, market: any = undefined): any[] {\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            const tier = this.safeDict (info, i, {});\n'
            + '            tiers.push (tier);\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('ParseMarketLeverageTiers(info []any,');
        expect (out).toContain ('len(info)');
        expect (out).not.toContain ('GetArrayLength(info)');
    });

    test ('positive: parseLeverageTiers override with []any callers types response []any and uses len(response)', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchTiers (response: Dict) {\n'
            + '        const data = this.safeList (response, \'result\', []);\n'
            + '        return this.parseLeverageTiers (data);\n'
            + '    }\n'
            + '    override parseLeverageTiers (response: any, symbols: any = undefined, marketIdKey: any = undefined): Dict {\n'
            + '        const result: Dict = {};\n'
            + '        for (let i = 0; i < response.length; i++) {\n'
            + '            const entry = this.safeDict (response, i);\n'
            + '            const id = this.safeString (entry, \'symbol\');\n'
            + '            result[id] = entry;\n'
            + '        }\n'
            + '        return result;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('ParseLeverageTiers(response []any,');
        expect (out).toContain ('len(response)');
        expect (out).not.toContain ('GetArrayLength(response)');
    });

    test ('positive: parseOrderBook override annotated object[] with []any callers types orderbook []any', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchBook (response: Dict, symbol: any) {\n'
            + '        const data = this.safeList (response, \'rows\', []);\n'
            + '        return this.parseOrderBook (data, symbol);\n'
            + '    }\n'
            + '    override parseOrderBook (orderbook: object[], symbol: any): Dict {\n'
            + '        const bids: List = [];\n'
            + '        for (let i = 0; i < orderbook.length; i++) {\n'
            + '            const level = this.safeList (orderbook, i);\n'
            + '            bids.push (level);\n'
            + '        }\n'
            + '        return { \'bids\': bids };\n'
            + '    }\n'
            + '}\n', {
            'pro/venue.ts': 'import venue from \'../venue.js\';\nclass proVenue extends venue {\n'
                + '    handleBook (message: any, symbol: any) {\n'
                + '        const payload = this.safeList (message, \'o\', []);\n'
                + '        return this.parseOrderBook (payload, symbol);\n'
                + '    }\n}\n',
        });
        expect (out).toContain ('ParseOrderBook(orderbook []any,');
        expect (out).toContain ('len(orderbook)');
        expect (out).not.toContain ('GetArrayLength(orderbook)');
    });

    test ('negative: parseMarketLeverageTiers reachable from base parseLeverageTiers keeps info any', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchAll (tiers: Dict) {\n'
            + '        return this.parseLeverageTiers (tiers);\n'
            + '    }\n'
            + '    fetchOne (response: Dict) {\n'
            + '        const data = this.safeList (response, \'data\', []);\n'
            + '        return this.parseMarketLeverageTiers (data);\n'
            + '    }\n'
            + '    override parseMarketLeverageTiers (info: any, market: any = undefined): any[] {\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            tiers.push (this.safeDict (info, i, {}));\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('ParseMarketLeverageTiers(info any,');
        expect (out).toContain ('GetArrayLength(info)');
    });

    test ('negative: boxed caller keeps info any', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchTiers (raw: any) {\n'
            + '        return this.parseMarketLeverageTiers (raw);\n'
            + '    }\n'
            + '    override parseMarketLeverageTiers (info: any, market: any = undefined): any[] {\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            tiers.push (this.safeDict (info, i, {}));\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('ParseMarketLeverageTiers(info any,');
        expect (out).toContain ('GetArrayLength(info)');
    });

    test ('negative: nil-compared or reassigned param keeps info any', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchTiers (response: Dict) {\n'
            + '        const data = this.safeList (response, \'data\', []);\n'
            + '        return this.parseMarketLeverageTiers (data);\n'
            + '    }\n'
            + '    override parseMarketLeverageTiers (info: any, market: any = undefined): any[] {\n'
            + '        if (info === undefined) {\n'
            + '            info = [];\n'
            + '        }\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            tiers.push (this.safeDict (info, i, {}));\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('ParseMarketLeverageTiers(info any,');
    });

    test ('negative: derived pro caller passing boxed arg keeps orderbook any', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchBook (response: Dict, symbol: any) {\n'
            + '        const data = this.safeList (response, \'rows\', []);\n'
            + '        return this.parseOrderBook (data, symbol);\n'
            + '    }\n'
            + '    override parseOrderBook (orderbook: object[], symbol: any): Dict {\n'
            + '        const bids: List = [];\n'
            + '        for (let i = 0; i < orderbook.length; i++) {\n'
            + '            bids.push (this.safeList (orderbook, i));\n'
            + '        }\n'
            + '        return { \'bids\': bids };\n'
            + '    }\n'
            + '}\n', {
            'pro/venue.ts': 'import venue from \'../venue.js\';\nclass proVenue extends venue {\n'
                + '    handleBook (message: any, symbol: any) {\n'
                + '        return this.parseOrderBook (message, symbol);\n'
                + '    }\n}\n',
        });
        expect (out).toContain ('ParseOrderBook(orderbook any,');
    });

    test ('negative: parseLeverageTiers without .length keeps response any', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    fetchTiers (response: Dict) {\n'
            + '        const data = this.safeList (response, \'result\', []);\n'
            + '        return this.parseLeverageTiers (data);\n'
            + '    }\n'
            + '    override parseLeverageTiers (response: any, symbols: any = undefined, marketIdKey: any = undefined): Dict {\n'
            + '        return this.safeDict (response, 0, {});\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('ParseLeverageTiers(response any,');
    });

    test ('positive: early-exit !Array.isArray guard narrows to slice for len and safeDict', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    parseEmulated (info: any): any[] { return [ info ]; }\n'
            + '    parseRows (body: string): any[] {\n'
            + '        const info = this.parseJson (body);\n'
            + '        if (!Array.isArray (info)) {\n'
            + '            return this.parseEmulated (info);\n'
            + '        }\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            const item = this.safeDict (info, i);\n'
            + '            tiers.push (item);\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('infoArr, isArr := info.([]any)');
        expect (out).toContain ('return this.ParseEmulated(info)');
        expect (out).toContain ('len(infoArr)');
        expect (out).not.toContain ('GetArrayLength(info)');
    });

    test ('negative: non-exiting !Array.isArray guard does not narrow', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    parseEmulated (info: any): any[] { return [ info ]; }\n'
            + '    parseRows (body: string): any[] {\n'
            + '        const info = this.parseJson (body);\n'
            + '        if (!Array.isArray (info)) {\n'
            + '            this.parseEmulated (info);\n'
            + '        }\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            tiers.push (this.safeDict (info, i));\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('GetArrayLength(info)');
        expect (out).not.toContain ('infoArr, isArr :=');
    });

    test ('negative: reassigned variable after !Array.isArray guard does not narrow', () => {
        const out = print ('class venue extends Exchange {\n'
            + '    parseEmulated (info: any): any[] { return [ info ]; }\n'
            + '    parseRows (body: string): any[] {\n'
            + '        let info = this.parseJson (body);\n'
            + '        if (!Array.isArray (info)) {\n'
            + '            return this.parseEmulated (info);\n'
            + '        }\n'
            + '        info = [];\n'
            + '        const tiers: List = [];\n'
            + '        for (let i = 0; i < info.length; i++) {\n'
            + '            tiers.push (this.safeDict (info, i));\n'
            + '        }\n'
            + '        return tiers;\n'
            + '    }\n'
            + '}\n');
        expect (out).toContain ('GetArrayLength(info)');
        expect (out).not.toContain ('infoArr, isArr :=');
    });

    test ('positive/negative: []-seeded List endpoint local admits info property value, rejects non-info property', () => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h103g06-info-'));
        try {
            const src = path.join (dir, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'types.ts'), 'export type Dict = { [key: string]: any };\nexport type List = any[];\n');
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'),
                "import { Dict, List } from './types.js';\n"
                + 'export class Exchange {\n'
                + '    request (p: string, a: string[], m: string, params: Dict = {}): Promise<any> { return undefined; }\n'
                + '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n'
                + '}\n');
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'),
                "import { Dict, List } from '../base/types.js';\n"
                + "import { Exchange as _Exchange } from '../base/Exchange.js';\n"
                + 'abstract class Exchange extends _Exchange {\n'
                + '    privateGetA (params: Dict = {}): Promise<List> { return this.request ("a", [ "private" ], "GET", params); }\n'
                + '}\nexport default Exchange;\n');
            fs.writeFileSync (path.join (dir, 'go', 'v4', 'ex_api.go'),
                'package ccxt\n\nfunc (this *Ex) PrivateGetA(args ...any) <-chan EndpointResult[[]any] {\n\treturn nil\n}\n');
            fs.writeFileSync (path.join (src, 'ex.ts'),
                "import Exchange from './abstract/ex.js';\n"
                + "import { Dict, List } from './base/types.js';\n"
                + 'export default class ex extends Exchange {\n'
                + '    async posInfo (dictInfo: Dict, flag: boolean) {\n'
                + '        let data: List = [];\n'
                + '        if (flag) {\n'
                + '            data = await this.privateGetA ({});\n'
                + '        }\n'
                + '        const result: Dict = { \'info\': (dictInfo !== undefined) ? dictInfo : data };\n'
                + '        for (let i = 0; i < data.length; i++) {\n'
                + '            result[\'last\'] = this.safeDict (data, i);\n'
                + '        }\n'
                + '        return result;\n'
                + '    }\n'
                + '    async negOther (flag: boolean) {\n'
                + '        let data: List = [];\n'
                + '        if (flag) {\n'
                + '            data = await this.privateGetA ({});\n'
                + '        }\n'
                + '        const result: Dict = { \'other\': data };\n'
                + '        for (let i = 0; i < data.length; i++) {\n'
                + '            result[\'last\'] = this.safeDict (data, i);\n'
                + '        }\n'
                + '        return result;\n'
                + '    }\n'
                + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async', 'asyncSuffixExemptPaths': [ '(^|/)ts/src/abstract/' ] } } as any);
            installCcxtGoHooks (t.goTranspiler);
            const out: string = t.transpileGoByPath (path.join (src, 'ex.ts')).content;
            const fn = (name: string) => {
                const start = out.indexOf ('func (this *ex) ' + name + 'Body(');
                const next = out.indexOf ('\nfunc ', start + 1);
                return out.slice (start, (next < 0) ? out.length : next);
            };
            expect (fn ('posInfo')).toMatch (/var data \[\]any = \[\]any\{\}\n/);
            expect (fn ('posInfo')).toContain ('len(data)');
            expect (fn ('negOther')).toMatch (/var data any = \[\]any\{\}\n/);
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    });
});
