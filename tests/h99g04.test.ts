import fs from 'fs';
import path from 'path';
import * as os from 'os';
import { Transpiler, installCcxtGoHooks, installCcxtGoLocalTypes } from '../src/transpiler';

describe ('go sibling-file Num parameter: a required float64 parameter of the calling method is addressable', () => {
    const BASE =
        'export type Num = number | undefined;\n' +
        'export type Dict = { [key: string]: any };\n' +
        'export class Exchange {\n' +
        '    other (x: any): any { return x; }\n' +
        '    async createOrder (symbol: string, amount: number, params: Dict = {}): Promise<Dict> { return {}; }\n' +
        '    async createOrderWs (symbol: string, amount: number, params: Dict = {}): Promise<Dict> { return {}; }\n' +
        '    async tagOrderWs (symbol: string, tag: string, params: Dict = {}): Promise<Dict> { return {}; }\n' +
        '}\n';
    const VENUE =
        "import { Exchange, Num, Dict } from './base/Exchange';\n" +
        'export class ex extends Exchange {\n' +
        '    override async createOrder (symbol: string, amount: number, params: Dict = {}): Promise<Dict> {\n' +
        '        return this.createOrderRequest (symbol, amount, params);\n' +
        '    }\n' +
        '    createOrderRequest (symbol: string, amount: Num, params: Dict = {}): Dict {\n' +
        '        const request: Dict = { "symbol": symbol };\n' +
        '        if (amount !== undefined) {\n' +
        '            request["amount"] = amount;\n' +
        '        }\n' +
        '        return request;\n' +
        '    }\n' +
        '}\n';
    const PRO = (method: string) =>
        "import exRest from '../ex';\n" +
        "import { Num, Dict } from '../base/Exchange';\n" +
        'export class ex extends exRest {\n' + method + '}\n';
    const WS = (body: string) => PRO ('    override async createOrderWs (symbol: string, amount: number, params: Dict = {}): Promise<Dict> {\n' + body + '    }\n');
    const print = (pro: string): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h99g04-'));
        const root = path.join (dir, 'ts', 'src');
        try {
            fs.mkdirSync (path.join (root, 'base'), { recursive: true });
            fs.mkdirSync (path.join (root, 'pro'), { recursive: true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'ex.ts'), VENUE);
            fs.writeFileSync (path.join (root, 'pro', 'ex.ts'), pro);
            const t = new Transpiler ({ verbose: false, go: { asyncMethodSuffix: 'Async' } });
            installCcxtGoLocalTypes ((t as any).goTranspiler, undefined, { 'createOrder': [ 1 ], 'createOrderWs': [ 1 ] });
            installCcxtGoHooks ((t as any).goTranspiler);
            return t.transpileGoByPath (path.join (root, 'ex.ts')).content;
        } finally {
            fs.rmSync (dir, { recursive: true, force: true });
        }
    };

    test ('a sibling caller handing on its own required float64 parameter proves *float64', () => {
        const typed = print (WS ('        return this.createOrderRequest (symbol, amount, params);\n'));
        expect (typed).toContain ('amount *float64, optionalArgs');
        expect (typed).toContain ('CreateOrderRequest(symbol, &amount, params)');
        expect (typed).toContain ('amount != nil');
        expect (typed).not.toContain ('IsEqual(amount, nil)');
    });
    test ('nil: a sibling caller passing undefined keeps the box', () => {
        const boxed = print (WS ('        return this.createOrderRequest (symbol, undefined, params);\n'));
        expect (boxed).toContain ('CreateOrderRequest(symbol any, amount any');
    });
    test ('missing value: a sibling caller passing a computed local keeps the box', () => {
        const boxed = print (WS ('        const a = this.other (amount);\n        return this.createOrderRequest (symbol, a, params);\n'));
        expect (boxed).toContain ('CreateOrderRequest(symbol any, amount any');
    });
    test ('wrong kind: a sibling caller passing a string parameter keeps the box', () => {
        const boxed = print (PRO ('    override async tagOrderWs (symbol: string, tag: string, params: Dict = {}): Promise<Dict> {\n        return this.createOrderRequest (symbol, tag as any, params);\n    }\n'));
        expect (boxed).toContain ('CreateOrderRequest(symbol any, amount any');
    });
    test ('mutation: a sibling caller that rebinds the parameter keeps the box', () => {
        const boxed = print (WS ('        amount = this.other (amount);\n        return this.createOrderRequest (symbol, amount, params);\n'));
        expect (boxed).toContain ('CreateOrderRequest(symbol any, amount any');
    });
    test ('escape: a sibling caller passing an optional Num parameter keeps the earlier answer', () => {
        const boxed = print (PRO ('    async editWs (symbol: string, amount: Num = undefined, params: Dict = {}): Promise<Dict> {\n        this.other (amount);\n        return this.createOrderRequest (symbol, amount, params);\n    }\n'));
        expect (boxed).toContain ('CreateOrderRequest(symbol any, amount any');
    });
});
