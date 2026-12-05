import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const files: Record<string, string> = {
    'ts/src/base/ws/Client.ts': 'export default class Client {\n    url: string;\n    subscriptions: any;\n    futures: any;\n    lastPong: any;\n    keepAlive: number;\n}\n',
    'ts/src/base/ws/WsClient.ts': "import Client from './Client.js';\nexport default class WsClient extends Client {\n}\n",
    'ts/src/base/Exchange.ts': "import WsClient from './ws/WsClient.js';\nexport default class Exchange {\n    client (url: string): WsClient { return new WsClient (); }\n    milliseconds (): number { return 0; }\n    safeInteger (obj: any, key: any, def?: any): any { return def; }\n}\n",
    'ts/src/pro/venue.ts': "import Exchange from '../base/Exchange.js';\nimport Client from '../base/ws/Client.js';\nexport default class venue extends Exchange {\n" +
        "    handlePing (client: Client) {\n        client.lastPong = this.milliseconds ();\n    }\n" +
        "    handleTimestamp (client: Client, ts: any) {\n        client.lastPong = ts;\n        return ts;\n    }\n" +
        "    handlePong (client: Client, message: any) {\n        client.lastPong = this.safeInteger (message, 'pong', this.milliseconds ());\n    }\n" +
        "    negotiate (url: string, pingInterval: any) {\n        const client = this.client (url);\n        client.keepAlive = pingInterval as number;\n        return url;\n    }\n" +
        "    nonClientWrite (other: any) {\n        other.lastPong = this.milliseconds ();\n    }\n}\n",
};

describe ('H131-R06 rust ws client lastPong / keepAlive native writes', () => {
    let out = '';
    beforeAll (() => {
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h131r06-'));
        for (const [ rel, text ] of Object.entries (files)) {
            fs.mkdirSync (path.dirname (path.join (root, rel)), { recursive: true });
            fs.writeFileSync (path.join (root, rel), text);
        }
        const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        out = t.transpileRustByPath (path.join (root, 'ts', 'src', 'pro', 'venue.ts')).content;
        fs.rmSync (root, { recursive: true, force: true });
    });

    test ('positive: client.lastPong = this.milliseconds () emits set_last_pong(self.milliseconds())', () => {
        const fn = out.slice (out.indexOf ('fn handlePing'), out.indexOf ('fn handleTimestamp'));
        expect (fn).toContain ('client.set_last_pong(self.milliseconds())');
        expect (fn).not.toContain ('client.lastPong');
    });

    test ('positive: client.lastPong = ts borrows bare local without cloning', () => {
        const fn = out.slice (out.indexOf ('fn handleTimestamp'), out.indexOf ('fn handlePong'));
        expect (fn).toContain ('client.set_last_pong(&ts)');
        expect (fn).not.toContain ('ts.clone()');
        expect (fn).not.toContain ('client.lastPong');
    });

    test ('positive: client.lastPong = this.safeInteger(...) emits set_last_pong', () => {
        const fn = out.slice (out.indexOf ('fn handlePong'), out.indexOf ('fn negotiate'));
        expect (fn).toContain ('client.set_last_pong(self.safeInteger(');
        expect (fn).not.toContain ('client.lastPong');
    });

    test ('positive: this.client local with client.keepAlive write types as ClientHandle and emits set_keep_alive', () => {
        const fn = out.slice (out.indexOf ('fn negotiate'), out.indexOf ('fn nonClientWrite'));
        expect (fn).toContain ('let mut client: crate::pro::ws_client::ClientHandle = crate::pro::ws_client::ClientHandle::from_value(&self.client(');
        expect (fn).toContain ('client.set_keep_alive(&pingInterval)');
        expect (fn).not.toContain ('client.keepAlive');
    });

    test ('negative: non-Client receiver does not emit set_last_pong', () => {
        const fn = out.slice (out.indexOf ('fn nonClientWrite'));
        expect (fn).not.toContain ('set_last_pong');
    });
});
