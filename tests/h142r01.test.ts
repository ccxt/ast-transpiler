import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H142-R01 WS client handle routing (future, resolve, literal client.futures[k])', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h142r01-'));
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
        '    subscriptions: { [key: string]: any } = {};\n' +
        '    futures: { [key: string]: any } = {};\n' +
        '    resolve (value: any, hash?: string): any { return value; }\n' +
        '    reject (err: any, hash?: string): any { return err; }\n' +
        '    future (hash: string): any { return hash; }\n' +
        '    reusableFuture (hash: string): any { return hash; }\n' +
        '}\n';

    const baseExchangeSrc =
        'import Client from "./ws/Client.js";\n' +
        'export type Dict = { [key: string]: any };\n' +
        'export class Exchange {\n' +
        '    id: string = "demo";\n' +
        '    client (url: string): Client { return new Client (); }\n' +
        '    delay (timeout: number, method: any, ...args: any[]): void {}\n' +
        '    handleMessage (client: Client, message: Dict): void {}\n' +
        '}\n';

    const baseFiles = {
        'base/ws/Client.ts': clientSrc,
        'base/Exchange.ts': baseExchangeSrc,
        'demo.ts': "import { Exchange } from './base/Exchange.js';\nexport default class demo extends Exchange {}\n",
    };

    test ('positive: boxed async handler routes client.resolve and client.future through __ch ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async loadSnapshot (client: Client, message: Dict) {\n' +
            '        const hash = "positions";\n' +
            '        client.future (hash);\n' +
            '        client.resolve (message, hash);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let __ch = crate::pro::ws_client::ClientHandle::from_value(&client);');
        expect (out).toContain ('__ch.future(hash.as_str());');
        expect (out).toContain ('__ch.resolve(');
        expect (out).not.toContain ('client.future(');
        expect (out).not.toContain ('client.resolve(');
    });

    test ('positive: boxed local client = this.client(url) routes client.future through __ch ClientHandle', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async waitUnsub (url: string, unsubHash: string) {\n' +
            '        const client = this.client (url);\n' +
            '        if (unsubHash in client.subscriptions) {\n' +
            '            this.delay (1000, this.expire, client, unsubHash);\n' +
            '            await client.future (unsubHash);\n' +
            '        }\n' +
            '    }\n' +
            '    expire (client: Client, h: string) {}\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let __ch = crate::pro::ws_client::ClientHandle::from_value(&client);');
        expect (out).toContain ('__ch.future(');
        expect (out).not.toContain ('client.future(');
    });

    test ('positive: literal client.futures["authenticated"] settles through typed Flight local', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            "import { Dict } from '../base/Exchange.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async handleAuth (client: Client, message: Dict) {\n' +
            '        const promise = client.futures["authenticated"];\n' +
            '        promise.resolve (message);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let mut promise: crate::pro::ws_client::Flight = __ch.get_future("authenticated");');
        expect (out).toContain ('promise.resolve(');
        expect (out).not.toContain ('let mut promise: Value');
    });

    test ('negative: literal client.futures["authenticated"] returned as Value stays boxed via Value::from', () => {
        const pro =
            "import demoRest from '../demo.js';\n" +
            "import Client from '../base/ws/Client.js';\n" +
            'export default class demo extends demoRest {\n' +
            '    async readAuthFuture (client: Client) {\n' +
            '        const promise = client.futures["authenticated"];\n' +
            '        return promise;\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ ...baseFiles, 'pro/demo.ts': pro }, 'pro/demo.ts');
        expect (out).toContain ('let mut promise: Value = Value::from(__ch.get_future("authenticated"));');
        expect (out).not.toContain ('let mut promise: crate::pro::ws_client::Flight');
    });
});
