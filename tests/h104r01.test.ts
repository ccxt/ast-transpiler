import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H104 eliminates remaining into_list call sites', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h104r01-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (root, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: {} });
            return t.transpileRustByPath (path.join (root, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    test ('positive: single-hash watch with numberToString(nonce()) uses watch_list + resolve_list with zero into_list', () => {
        const base =
            'export type Dict = { [key: string]: any };\n' +
            'export type List = any[];\n' +
            'export type Str = string | undefined;\n' +
            'export type int = number;\n' +
            'export interface Order { id?: string; }\n' +
            'export class Exchange {\n' +
            '    urls: any = {};\n' +
            '    nonce (): int { return 1; }\n' +
            '    numberToString (x: any): string { return String (x); }\n' +
            '    async watch (url: any, hash: any, msg?: any, sub?: any, s?: any): Promise<any> { return undefined; }\n' +
            '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
            '    safeDict (o: any, k: any, d?: any): any { return undefined; }\n' +
            '    safeList (o: any, k: any, d?: any): any[] { return []; }\n' +
            '}\n';
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict, Order } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async tradeRequest (name: string, params: Dict = {}): Promise<Order[]> {\n' +
            '        const url = this.safeString (this.urls["api"], "private", "");\n' +
            '        const messageHash = this.numberToString (this.nonce ());\n' +
            '        const subscribe: Dict = { "id": messageHash, "event": name, "params": params };\n' +
            '        return await this.watch (url, messageHash, subscribe, messageHash);\n' +
            '    }\n' +
            '    async createOrderWs (params: Dict = {}): Promise<Order> {\n' +
            '        const orders = await this.tradeRequest ("createOrder", params);\n' +
            '        const order = this.safeDict (orders, 0) as Order;\n' +
            '        return order;\n' +
            '    }\n' +
            '    handleOrderRequest (client: Client, message: Dict) {\n' +
            '        const messageHash = this.safeString (message, "id");\n' +
            '        const data: Dict[] = this.safeList (message, "data", []);\n' +
            '        const orders: Order[] = [];\n' +
            '        for (let i = 0; i < data.length; i++) {\n' +
            '            orders.push (data[i]);\n' +
            '        }\n' +
            '        client.resolve (orders, messageHash);\n' +
            '    }\n' +
            '    handleMessage (client: Client, message: Dict) {\n' +
            '        this.handleOrderRequest (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': 'export default class Client { resolve (value: any, hash?: string): any { return value; } }\n',
            'base/Exchange.ts': base,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('-> crate::value::List');
        expect (out).toContain ('self.watch_list(');
        expect (out).toContain ('let mut orders: crate::value::List = self.tradeRequest("createOrder", &[params]).await;');
        expect (out).toContain ('client.resolve_list(orders, messageHash.as_deref())');
        expect (out).not.toContain ('.await.into_list()');
    });

    test ('negative: single-hash watch with non-digit extra waiter stays on Value channel', () => {
        const base =
            'export type Dict = { [key: string]: any };\n' +
            'export type int = number;\n' +
            'export interface Order { id?: string; }\n' +
            'export class Exchange {\n' +
            '    urls: any = {};\n' +
            '    nonce (): int { return 1; }\n' +
            '    numberToString (x: any): string { return String (x); }\n' +
            '    async watch (url: any, hash: any, msg?: any, sub?: any, s?: any): Promise<any> { return undefined; }\n' +
            '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
            '    safeList (o: any, k: any, d?: any): any[] { return []; }\n' +
            '}\n';
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict, Order } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async tradeRequest (name: string, params: Dict = {}): Promise<Order[]> {\n' +
            '        const messageHash = this.numberToString (this.nonce ());\n' +
            '        const subscribe: Dict = { "id": messageHash };\n' +
            '        return await this.watch ("wss://x", messageHash, subscribe, messageHash);\n' +
            '    }\n' +
            '    async watchOther (id: string): Promise<any> {\n' +
            '        return await this.watch ("wss://x", id, {}, id);\n' +
            '    }\n' +
            '    handleOrderRequest (client: Client, message: Dict) {\n' +
            '        const messageHash = this.safeString (message, "id");\n' +
            '        const orders: Order[] = [];\n' +
            '        orders.push (message);\n' +
            '        client.resolve (orders, messageHash);\n' +
            '    }\n' +
            '    handleMessage (client: Client, message: Dict) {\n' +
            '        this.handleOrderRequest (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': 'export default class Client { resolve (value: any, hash?: string): any { return value; } }\n',
            'base/Exchange.ts': base,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).not.toContain ('self.watch_list(');
        expect (out).not.toContain ('resolve_list');
    });

    test ('filterByLimit takes crate::value::List and filterBySinceLimit builds result as List with zero into_list', () => {
        const base =
            'export type Int = number | undefined;\n' +
            'export type IndexType = string | number;\n' +
            'export class Exchange {\n' +
            '    toArray (x: any): any[] { return []; }\n' +
            '    arraySlice (a: any, s: any, e?: any): any[] { return []; }\n' +
            '    safeFloat (o: any, k: any): number | undefined { return undefined; }\n' +
            '    safeInteger (o: any, k: any): number | undefined { return undefined; }\n' +
            '    sortBy (a: any, k: any, desc?: boolean): any[] { return []; }\n' +
            '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
            '    filterByLimit (array: any[], limit: Int = undefined, key: IndexType = "timestamp", fromStart: boolean = false): any[] {\n' +
            '        if (limit !== undefined) {\n' +
            '            const arrayLength = array.length;\n' +
            '            if (arrayLength > 0) {\n' +
            '                const first = this.safeFloat (array[0], key);\n' +
            '                const last = this.safeFloat (array[arrayLength - 1], key);\n' +
            '                if (first !== undefined && last !== undefined) {\n' +
            '                    return this.arraySlice (array, 0, limit);\n' +
            '                }\n' +
            '            }\n' +
            '        }\n' +
            '        return array;\n' +
            '    }\n' +
            '    filterBySinceLimit (array: object[] | undefined, since: Int = undefined, limit: Int = undefined, key: IndexType = "timestamp", tail = false): any[] {\n' +
            '        if (array === undefined) { return []; }\n' +
            '        const parsedArray: any[] = this.toArray (array);\n' +
            '        let result = parsedArray;\n' +
            '        if (since !== undefined) {\n' +
            '            result = [];\n' +
            '            for (let i = 0; i < parsedArray.length; i++) {\n' +
            '                const entry = parsedArray[i];\n' +
            '                result.push (entry);\n' +
            '            }\n' +
            '        }\n' +
            '        if (tail && limit !== undefined) { return this.arraySlice (result, -limit); }\n' +
            '        return this.filterByLimit (result, limit, key, false);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/Exchange.ts': base }, 'base/Exchange.ts');
        expect (out).toContain ('pub fn filterByLimit(&self, array: crate::value::List, optional_args: &[Value])');
        expect (out).toContain ('array.get(0).cloned().unwrap_or(Value::Null)');
        expect (out).toContain ('array.get((arrayLength - 1) as usize).cloned().unwrap_or(Value::Null)');
        expect (out).toContain ('let mut result: crate::value::List = std::sync::Arc::clone(&parsedArray);');
        expect (out).toContain ('return self.filterByLimit(result,');
        expect (out).not.toContain ('return array.into_list()');
    });

    test ('positive: subscribe helper with guaranteed non-empty symbols does not block watch_list', () => {
        const base =
            'export type Dict = { [key: string]: any };\n' +
            'export type List = any[];\n' +
            'export type Strings = string[] | undefined;\n' +
            'export type int = number;\n' +
            'export interface Order { id?: string; }\n' +
            'export class Exchange {\n' +
            '    urls: any = {};\n' +
            '    nonce (): int { return 1; }\n' +
            '    numberToString (x: any): string { return String (x); }\n' +
            '    isEmpty (x: any): boolean { return false; }\n' +
            '    async watch (url: any, hash: any, msg?: any, sub?: any, s?: any): Promise<any> { return undefined; }\n' +
            '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
            '    safeDict (o: any, k: any, d?: any): any { return undefined; }\n' +
            '    safeList (o: any, k: any, d?: any): any[] { return []; }\n' +
            '}\n';
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict, Order, Strings } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async subscribe (name: string, messageHash: string, symbols: Strings = undefined): Promise<any> {\n' +
            '        const symbolsSuffix = (symbols === undefined) ? "" : symbols.join (",");\n' +
            '        let symbolsHash: string = messageHash;\n' +
            '        if (!this.isEmpty (symbols)) {\n' +
            '            symbolsHash = messageHash + "::" + symbolsSuffix;\n' +
            '        }\n' +
            '        return await this.watch ("wss://x", symbolsHash, {}, symbolsHash);\n' +
            '    }\n' +
            '    async watchOHLCV (symbol: string, timeframe: string): Promise<any> {\n' +
            '        const channel = this.safeString (this.urls, timeframe, timeframe);\n' +
            '        return await this.subscribe (channel, channel, [ symbol ]);\n' +
            '    }\n' +
            '    async watchBalance (): Promise<any> {\n' +
            '        return await this.subscribe ("balances", "balances", undefined);\n' +
            '    }\n' +
            '    async tradeRequest (name: string, params: Dict = {}): Promise<Order[]> {\n' +
            '        const messageHash = this.numberToString (this.nonce ());\n' +
            '        const subscribe: Dict = { "id": messageHash, "event": name };\n' +
            '        return await this.watch ("wss://x", messageHash, subscribe, messageHash);\n' +
            '    }\n' +
            '    async createOrderWs (params: Dict = {}): Promise<Order> {\n' +
            '        const orders = await this.tradeRequest ("createOrder", params);\n' +
            '        return this.safeDict (orders, 0) as Order;\n' +
            '    }\n' +
            '    handleOrderRequest (client: Client, message: Dict) {\n' +
            '        const messageHash = this.safeString (message, "id");\n' +
            '        const orders: Order[] = [];\n' +
            '        orders.push (message);\n' +
            '        client.resolve (orders, messageHash);\n' +
            '    }\n' +
            '    handleMessage (client: Client, message: Dict) {\n' +
            '        this.handleOrderRequest (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': 'export default class Client { resolve (value: any, hash?: string): any { return value; } }\n',
            'base/Exchange.ts': base,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('self.watch_list(');
        expect (out).toContain ('client.resolve_list(orders, messageHash.as_deref())');
        expect (out).not.toContain ('.await.into_list()');
    });

    test ('negative: subscribe helper with nullable symbols and unknown hash blocks watch_list', () => {
        const base =
            'export type Dict = { [key: string]: any };\n' +
            'export type Strings = string[] | undefined;\n' +
            'export type int = number;\n' +
            'export interface Order { id?: string; }\n' +
            'export class Exchange {\n' +
            '    urls: any = {};\n' +
            '    nonce (): int { return 1; }\n' +
            '    numberToString (x: any): string { return String (x); }\n' +
            '    isEmpty (x: any): boolean { return false; }\n' +
            '    async watch (url: any, hash: any, msg?: any, sub?: any, s?: any): Promise<any> { return undefined; }\n' +
            '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
            '}\n';
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict, Order, Strings } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async subscribe (name: string, messageHash: string, symbols: Strings = undefined): Promise<any> {\n' +
            '        const symbolsSuffix = (symbols === undefined) ? "" : symbols.join (",");\n' +
            '        let symbolsHash: string = messageHash;\n' +
            '        if (!this.isEmpty (symbols)) {\n' +
            '            symbolsHash = messageHash + "::" + symbolsSuffix;\n' +
            '        }\n' +
            '        return await this.watch ("wss://x", symbolsHash, {}, symbolsHash);\n' +
            '    }\n' +
            '    async watchDynamic (channel: string): Promise<any> {\n' +
            '        return await this.subscribe (channel, channel, undefined);\n' +
            '    }\n' +
            '    async tradeRequest (name: string, params: Dict = {}): Promise<Order[]> {\n' +
            '        const messageHash = this.numberToString (this.nonce ());\n' +
            '        const subscribe: Dict = { "id": messageHash };\n' +
            '        return await this.watch ("wss://x", messageHash, subscribe, messageHash);\n' +
            '    }\n' +
            '    handleOrderRequest (client: Client, message: Dict) {\n' +
            '        const messageHash = this.safeString (message, "id");\n' +
            '        const orders: Order[] = [];\n' +
            '        orders.push (message);\n' +
            '        client.resolve (orders, messageHash);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': 'export default class Client { resolve (value: any, hash?: string): any { return value; } }\n',
            'base/Exchange.ts': base,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).not.toContain ('self.watch_list(');
        expect (out).not.toContain ('resolve_list');
    });
});
