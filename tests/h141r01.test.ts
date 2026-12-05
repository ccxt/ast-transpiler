import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H141-R01 WS client handle routing (set_keep_alive, set_last_pong, send, reset, reject)', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h141r01-'));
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
        '    keepAlive: number = 0;\n' +
        '    subscriptions: { [key: string]: any } = {};\n' +
        '    futures: { [key: string]: any } = {};\n' +
        '    resolve (value: any, hash?: string): any { return value; }\n' +
        '    reject (err: any, hash?: string): any { return err; }\n' +
        '    send (message: any): any { return undefined; }\n' +
        '    reset (err?: any): void {}\n' +
        '}\n';

    const orderBookSrc =
        'export class OrderBook {\n' +
        '    constructor (snapshot: any = {}, depth: any = undefined) {}\n' +
        '    limit (): any { return this; }\n' +
        '    reset (snapshot: any = {}): void {}\n' +
        '}\n';

    const baseExchangeSrc =
        'import Client from "./ws/Client.js";\n' +
        'export type Dict = { [key: string]: any };\n' +
        'export type int = number;\n' +
        'export class Exchange {\n' +
        '    id: string = "demo";\n' +
        '    options: Dict = {};\n' +
        '    milliseconds (): int { return 0; }\n' +
        '    safeValue (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeDict (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
        '    handleTextMessage (client: Client, message: string): void {}\n' +
        '    handleMessage (client: Client, message: Dict): void {}\n' +
        '    routeMessage (client: Client, message: any): void { this.handleTextMessage (client, message); this.handleMessage (client, message); }\n' +
        '}\n';

    const baseFiles = {
        'base/ws/Client.ts': clientSrc,
        'base/ws/OrderBook.ts': orderBookSrc,
        'base/Exchange.ts': baseExchangeSrc,
        'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
    };

    test ('positive: async pong routes client.send and client.reset through __ch ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async pong (client: Client, message: Dict) {\n' +
            '        await client.send ({ "op": "pong" });\n' +
            '        client.reset (message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let __ch = crate::pro::ws_client::ClientHandle::from_value(&client);');
        expect (out).toContain ('__ch.send(&[');
        expect (out).toContain ('__ch.reset(');
        expect (out).not.toContain ('client.send(');
        expect (out).not.toContain ('client.reset(');
    });

    test ('positive: override handleTextMessage and linked handlePong take &ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    override handleTextMessage (client: Client, message: string) {\n' +
            '        if (message === "pong") {\n' +
            '            this.handlePong (client, message);\n' +
            '        }\n' +
            '    }\n' +
            '    handlePong (client: Client, message: any) {\n' +
            '        client.lastPong = this.milliseconds ();\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handleTextMessage(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('pub fn handlePong(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('client.set_last_pong(self.milliseconds())');
    });

    test ('positive: boxed async handler routes client.reject and client.lastPong through __ch', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async handleAck (client: Client, message: Dict) {\n' +
            '        client.lastPong = this.milliseconds ();\n' +
            '        client.reject (message, "hash");\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let __ch = crate::pro::ws_client::ClientHandle::from_value(&client);');
        expect (out).toContain ('__ch.set_last_pong(self.milliseconds())');
        expect (out).toContain ('__ch.reject(');
        expect (out).not.toContain ('client.set_last_pong(');
        expect (out).not.toContain ('client.reject(');
    });

    test ('positive: safeValue local used only for reject types as Flight via Flight::from_value', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    failPending (connectId: string, err: any) {\n' +
            '        const urls = this.safeDict (this.options, "urls", {});\n' +
            '        const future = this.safeValue (urls, connectId);\n' +
            '        future.reject (err);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let mut future: crate::pro::ws_client::Flight = crate::pro::ws_client::Flight::from_value(&self.safeValue(');
        expect (out).toContain ('future.reject(');
    });

    test ('positive: new OrderBook in pro/test/base types as ccxt::pro::order_book::Book', () => {
        const testSrc =
            "import { OrderBook } from '../../../base/ws/OrderBook.js';\n" +
            'function testBook (snap: any) {\n' +
            '    const resetBook = new OrderBook (snap);\n' +
            '    resetBook.limit ();\n' +
            '    resetBook.reset (snap);\n' +
            '    const top = resetBook["bids"][0];\n' +
            '    return top;\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/test/base/test.orderBook.ts': testSrc }, 'pro/test/base/test.orderBook.ts');
        expect (out).toContain ('let mut resetBook: ccxt::pro::order_book::Book = ccxt::pro::order_book::Book::from_value(OrderBook::new(');
        expect (out).toContain ('resetBook.reset(');
        expect (out).toContain ('get_value(&resetBook.book_field("bids"), &Value::Int(0))');
        expect (out).not.toContain ('get_value(&resetBook,');
    });

    test ('negative: safeValue local returned as value does not become Flight', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    readPending (connectId: string) {\n' +
            '        const urls = this.safeDict (this.options, "urls", {});\n' +
            '        const future = this.safeValue (urls, connectId);\n' +
            '        return future;\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).not.toContain ('Flight::from_value');
    });

    test ('negative: direct venue call to handleTextMessage keeps client boxed', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    override handleTextMessage (client: Client, message: string) {\n' +
            '        client.lastPong = this.milliseconds ();\n' +
            '    }\n' +
            '    helper (raw: any) {\n' +
            '        this.handleTextMessage (raw, "pong");\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).not.toContain ('pub fn handleTextMessage(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('__ch.set_last_pong(self.milliseconds())');
    });
});
