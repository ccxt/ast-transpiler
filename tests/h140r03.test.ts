import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H140-R03 value.rs pub fn elimination (url, hashmap, str)', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h140r03-'));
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
        '    futures: { [key: string]: any } = {};\n' +
        '    resolve (value: any, hash?: string): any { return value; }\n' +
        '    reject (err: any, hash?: string): any { return err; }\n' +
        '    reset (err?: any): void {}\n' +
        '}\n';

    const cacheSrc =
        'export class ArrayCache {\n' +
        '    hashmap: any = {};\n' +
        '    constructor (maxSize?: number) {}\n' +
        '    append (item: any): void {}\n' +
        '    clear (): void {}\n' +
        '}\n' +
        'export class ArrayCacheBySymbolById extends ArrayCache {}\n';

    const baseExchangeSrc =
        'import Client from "./ws/Client.js";\n' +
        'import { ArrayCache } from "./ws/Cache.js";\n' +
        'export type Dict = { [key: string]: any };\n' +
        'export type Str = string | undefined;\n' +
        'export type int = number;\n' +
        'export class Exchange {\n' +
        '    orders!: ArrayCache;\n' +
        '    triggerOrders!: ArrayCache;\n' +
        '    clients: Dict = {};\n' +
        '    milliseconds (): int { return 0; }\n' +
        '    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }\n' +
        '    safeDict (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    findMessageHashes (client: any, element: string): string[] { return []; }\n' +
        '    ping (client: Client): Dict | Str { return undefined; }\n' +
        '    handleMessage (client: Client, message: Dict): void {}\n' +
        '    routeMessage (client: Client, message: Dict): void { this.handleMessage (client, message); this.ping (client); }\n' +
        '}\n';

    const baseFiles = {
        'base/ws/Client.ts': clientSrc,
        'base/ws/Cache.ts': cacheSrc,
        'base/Exchange.ts': baseExchangeSrc,
        'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
    };

    test ('positive: override ping with client.url and client.lastPong types client as &ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Str } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    override ping (client: Client): Str {\n' +
            '        const url = client.url;\n' +
            '        if (url.indexOf ("private") >= 0) {\n' +
            '            client.lastPong = this.milliseconds ();\n' +
            '        }\n' +
            '        return "ping";\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('pub fn ping(&self, client: &crate::pro::ws_client::ClientHandle)');
        expect (out).toContain ('Value::from(client.url())');
        expect (out).toContain ('client.set_last_pong(self.milliseconds())');
    });

    test ('positive: handler calling findMessageHashes keeps typed &ClientHandle and passes client.as_value()', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    handlePositions (client: Client, message: Dict) {\n' +
            '        const url = client.url;\n' +
            '        const hashes = this.findMessageHashes (client, "positions::");\n' +
            '        client.resolve (hashes, url);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handlePositions(&self, client: &crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('self.findMessageHashes(client.as_value()');
        expect (out).toContain ('Value::from(client.url())');
    });

    test ('positive: routed handleMessage calling client.reset + delete subscriptions + delete this.clients[client.url] upgrades to &mut ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    handleWsError (client: Client, message: Dict) {\n' +
            '        const key = this.safeString (message, "id");\n' +
            '        if (key !== undefined) {\n' +
            '            delete client.subscriptions[key];\n' +
            '        }\n' +
            '        client.reset (message);\n' +
            '        delete this.clients[client.url];\n' +
            '    }\n' +
            '    override handleMessage (client: Client, message: Dict) {\n' +
            '        this.handleWsError (client, message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('pub fn handleWsError(&self, client: &mut crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('pub fn handleMessage(&self, client: &mut crate::pro::ws_client::ClientHandle');
        expect (out).toContain ('client.remove_subscription(');
        expect (out).toContain ('Value::from(client.url())');
    });

    test ('positive: triggerOrders + ternary cache local types as Option<Cache> so hashmap() uses CacheSlot', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import { ArrayCacheBySymbolById } from '../base/ws/Cache.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    handleOrder (message: Dict, isTrigger: boolean) {\n' +
            '        if (this.orders === undefined) {\n' +
            '            this.orders = new ArrayCacheBySymbolById (1000);\n' +
            '            this.triggerOrders = new ArrayCacheBySymbolById (1000);\n' +
            '        }\n' +
            '        const cachedOrders = isTrigger ? this.triggerOrders : this.orders;\n' +
            '        const symbol = this.safeString (message, "symbol");\n' +
            '        const orders = this.safeDict (cachedOrders.hashmap, symbol, {});\n' +
            '        cachedOrders.append (orders);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('self.triggerOrders = Some(ArrayCacheBySymbolById::new(');
        expect (out).toContain ('let mut cachedOrders: Option<crate::pro::cache::Cache> =');
        expect (out).toContain ('cachedOrders.hashmap()');
        expect (out).not.toContain ('let mut cachedOrders: Value =');
    });

    test ('negative: direct venue call to ping keeps client boxed as Value', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Str } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    override ping (client: Client): Str {\n' +
            '        return client.url;\n' +
            '    }\n' +
            '    helper (raw: any): Str {\n' +
            '        return this.ping (raw);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).not.toContain ('pub fn ping(&self, client: &crate::pro::ws_client::ClientHandle)');
    });

    test ('positive: toFixed emits Value::from instead of Value::str', () => {
        const t = new Transpiler ({ verbose: false, rust: {} });
        const out = t.transpileRust ('class T { f (a: number) { return a.toFixed (4); } }').content;
        expect (out).toContain ('Value::from(format!("{:.*}", 4, a.as_f64().unwrap_or(0.0)))');
        expect (out).not.toContain ('Value::str(');
    });
});
