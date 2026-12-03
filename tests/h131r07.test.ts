import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H131-R07 small Value/pro helpers (reset0, on_pong, resolve_list)', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h131r07-'));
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

    const clientSrc =
        'export default class Client {\n' +
        '    url: string = "";\n' +
        '    lastPong: number = 0;\n' +
        '    subscriptions: { [key: string]: any } = {};\n' +
        '    resolve (value: any, hash?: string): any { return value; }\n' +
        '    onPong (): void {}\n' +
        '}\n';

    const baseExchangeSrc =
        'import Client from "./ws/Client.js";\n' +
        'export type Dict = { [key: string]: any };\n' +
        'export type Dictionary<T> = { [key: string]: T };\n' +
        'export type int = number;\n' +
        'export interface Order { id?: string; }\n' +
        'export interface WsOrderBook { reset (snapshot?: any): void; }\n' +
        'export class Exchange {\n' +
        '    urls: any = {};\n' +
        '    orderbooks: Dictionary<WsOrderBook> = {};\n' +
        '    milliseconds (): int { return 0; }\n' +
        '    nonce (): int { return 1; }\n' +
        '    numberToString (x: any): string { return String (x); }\n' +
        '    orderBook (snapshot?: any, depth?: any): WsOrderBook { return {} as WsOrderBook; }\n' +
        '    async watch (url: any, hash: any, msg?: any, sub?: any, s?: any): Promise<any> { return undefined; }\n' +
        '    safeValue (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
        '    safeDict (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeList (o: any, k: any, d?: any): any[] { return []; }\n' +
        '    handleMessage (client: Client, message: Dict): void {}\n' +
        '    routeMessage (client: Client, message: Dict): void { this.handleMessage (client, message); }\n' +
        '}\n';

    test ('positive: zero-arg orderbook.reset() emits reset(Value::Null)', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    handleOrderBook (client: Client, message: Dict) {\n' +
            '        const symbol = "BTC/USDT";\n' +
            '        let orderbook = this.safeValue (this.orderbooks, symbol);\n' +
            '        if (orderbook === undefined) {\n' +
            '            orderbook = this.orderBook ();\n' +
            '        } else {\n' +
            '            orderbook.reset ();\n' +
            '        }\n' +
            '        this.orderbooks[symbol] = orderbook;\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': clientSrc,
            'base/Exchange.ts': baseExchangeSrc,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('orderbook.reset(Value::Null);');
        expect (out).not.toContain ('reset0');
    });

    test ('negative: zero-arg reset() on non-book local does not inject Value::Null', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    clearCustom (message: Dict) {\n' +
            '        const custom: any = message;\n' +
            '        custom.reset ();\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': clientSrc,
            'base/Exchange.ts': baseExchangeSrc,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('custom.reset();');
        expect (out).not.toContain ('custom.reset(Value::Null)');
    });

    test ('positive: handleMessage calling client.onPong() types client as ClientHandle and emits 0-arg onPong()', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    override handleMessage (client: Client, message: Dict) {\n' +
            '        const event = this.safeString (message, "event");\n' +
            '        if (event === "pong") {\n' +
            '            client.onPong ();\n' +
            '        }\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': clientSrc,
            'base/Exchange.ts': baseExchangeSrc,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handleMessage(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('client.onPong();');
        expect (out).not.toContain ('client.onPong(&[])');
    });

    test ('positive: immutable callee of untyped handleMessage takes &ClientHandle and resolves typed List', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict, Order } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async tradeRequest (name: string, params: Dict = {}): Promise<Order[]> {\n' +
            '        const url = this.safeString (this.urls["api"], "private", "");\n' +
            '        const messageHash = this.numberToString (this.nonce ());\n' +
            '        return await this.watch (url, messageHash, params, messageHash);\n' +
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
            '    override handleMessage (client: Client, message: Dict) {\n' +
            '        const event = this.safeString (message, "event");\n' +
            '        if (event === "pong") {\n' +
            '            client.lastPong = this.milliseconds ();\n' +
            '        }\n' +
            '        this.handleOrderRequest (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': clientSrc,
            'base/Exchange.ts': baseExchangeSrc,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handleOrderRequest(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('client.resolve_list(orders, messageHash.as_deref())');
        expect (out).toContain ('pub fn handleMessage(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('self.handleOrderRequest(client, message);');
    });

    test ('positive: immutable callee of typed handleMessage lends client directly without as_value()', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    handlePongAck (client: Client, message: Dict) {\n' +
            '        client.resolve (message, "ack");\n' +
            '    }\n' +
            '    override handleMessage (client: Client, message: Dict) {\n' +
            '        this.handlePongAck (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': clientSrc,
            'base/Exchange.ts': baseExchangeSrc,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handlePongAck(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('pub fn handleMessage(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).not.toContain ('client.as_value()');
    });

    test ('positive: subscriptions-mutating callee of override handleMessage takes &mut ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    handleSub (client: Client, message: Dict) {\n' +
            '        client.subscriptions["k"] = true;\n' +
            '    }\n' +
            '    override handleMessage (client: Client, message: Dict) {\n' +
            '        this.handleSub (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/ws/Client.ts': clientSrc,
            'base/Exchange.ts': baseExchangeSrc,
            'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
            'pro/demo.ts': pro,
        }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handleSub(&self, client: &mut crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('pub fn handleMessage(&self, client: &mut crate::pro::ws_client::ClientHandle');
        expect (out).not.toContain ('pub fn handleSub(&self, client: Value');
    });
});
