import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { rustDispatch } from '../src/rustTranspiler';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('rust: H140-R04 ClientHandle post-write live reads and typed bool optional/dispatch', () => {
    const transpile = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h140r04-'));
        try {
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (tmp, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } } as any);
            return t.transpileRustByPath (path.join (tmp, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const clientDef = [
        'export default class Client {',
        '    url: string = "";',
        '    subscriptions: any = {};',
        '    futures: any = {};',
        '    resolve (result: any, messageHash: string): any { return result; }',
        '    reject (result: any, messageHash: string = undefined): any { return result; }',
        '    future (messageHash: string): any { return messageHash; }',
        '    reusableFuture (messageHash: string): any { return messageHash; }',
        '}',
    ].join ('\n') + '\n';

    const exchangeDef = [
        "import Client from './ws/Client.js';",
        'export interface Dict { [key: string]: any }',
        'export type Str = string | undefined;',
        'export default class Exchange {',
        '    client (url: string): Client { return new Client (); }',
        '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }',
        '    safeDict (o: any, k: any, d: Dict = undefined): Dict | undefined { return o; }',
        '    async fetchToken (): Promise<string> { return "tok"; }',
        '}',
    ].join ('\n') + '\n';

    test ('positive: this.client local with post-write live subscription reads types as ClientHandle', () => {
        const pro = [
            "import Exchange from '../base/Exchange.js';",
            "import type { Str } from '../base/Exchange.js';",
            'export default class venue extends Exchange {',
            '    async authSafeDict (url: string): Promise<Str> {',
            '        const client = this.client (url);',
            "        const messageHash = 'authFlight';",
            '        if (messageHash in client.futures) {',
            '            await client.future (messageHash);',
            "            return this.safeString (this.safeDict (client.subscriptions, 'authenticated'), 'token');",
            '        }',
            '        const future = client.reusableFuture (messageHash);',
            '        const tok = await this.fetchToken ();',
            "        client.subscriptions['authenticated'] = { 'token': tok };",
            '        client.resolve (tok, messageHash);',
            '        await future;',
            "        return this.safeString (this.safeDict (client.subscriptions, 'authenticated'), 'token');",
            '    }',
            '    async authIndexed (url: string): Promise<Str> {',
            '        const client = this.client (url);',
            "        const messageHash = 'authFlight';",
            '        const future = client.reusableFuture (messageHash);',
            '        const tok = await this.fetchToken ();',
            "        client.subscriptions['token'] = tok;",
            '        client.resolve (tok, messageHash);',
            '        await future;',
            "        return client.subscriptions['token'];",
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpile ({
            'ts/src/base/ws/Client.ts': clientDef,
            'ts/src/base/Exchange.ts': exchangeDef,
            'ts/src/pro/venue.ts': pro,
        }, 'ts/src/pro/venue.ts');
        expect (out).toContain ('let mut client: crate::pro::ws_client::ClientHandle = crate::pro::ws_client::ClientHandle::from_value(&self.client(url));');
        expect (out).toContain ('client.reusable_future(messageHash.as_str())');
        expect (out).toContain ('client.get_subscription("authenticated")');
        expect (out).toContain ('client.get_subscription("token")');
        expect (out).not.toContain ('let mut client: Value');
        expect (out).not.toContain ('let mut __ch');
    });

    test ('negative: whole-field overwrite client.subscriptions = {} keeps boxed Value local', () => {
        const pro = [
            "import Exchange from '../base/Exchange.js';",
            'export default class venue extends Exchange {',
            '    async resetSubs (url: string) {',
            '        const client = this.client (url);',
            '        client.subscriptions = {};',
            "        return client.subscriptions['token'];",
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpile ({
            'ts/src/base/ws/Client.ts': clientDef,
            'ts/src/base/Exchange.ts': exchangeDef,
            'ts/src/pro/venue.ts': pro,
        }, 'ts/src/pro/venue.ts');
        expect (out).toContain ('let mut client: Value = self.client(url);');
    });

    test ('positive: optional boolean parameters bind via optional_args.get().and_then(Value::as_bool).unwrap_or()', () => {
        const venue = [
            "import Exchange from './base/Exchange.js';",
            'export default class venue extends Exchange {',
            '    checkFlags (flagA: boolean = false, flagB: boolean = true) {',
            '        if (flagA || flagB) {',
            '            return 1;',
            '        }',
            '        return 0;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpile ({
            'ts/src/base/ws/Client.ts': clientDef,
            'ts/src/base/Exchange.ts': exchangeDef,
            'ts/src/venue.ts': venue,
        }, 'ts/src/venue.ts');
        expect (out).toContain ('let flagA: bool = optional_args.get(0).and_then(Value::as_bool).unwrap_or(false);');
        expect (out).toContain ('let flagB: bool = optional_args.get(1).and_then(Value::as_bool).unwrap_or(true);');
        expect (out).not.toContain ('is_truthy');
    });

    test ('negative: optional untyped parameter still uses get_arg', () => {
        const venue = [
            "import Exchange from './base/Exchange.js';",
            'export default class venue extends Exchange {',
            '    checkAny (x: any = undefined) {',
            '        return x;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpile ({
            'ts/src/base/ws/Client.ts': clientDef,
            'ts/src/base/Exchange.ts': exchangeDef,
            'ts/src/venue.ts': venue,
        }, 'ts/src/venue.ts');
        expect (out).toContain ('let x = get_arg(optional_args, 0, Value::Null);');
    });

    test ('positive: rustDispatch flag slots use as_bool().unwrap_or(false) without is_truthy', () => {
        expect (rustDispatch.arg ('flag', 0)).toBe ('args.get(0).and_then(crate::Value::as_bool).unwrap_or(false)');
        expect (rustDispatch.wsArg ('flag', 2)).toBe ('args.get(2).and_then(crate::Value::as_bool).unwrap_or(false)');
        expect (rustDispatch.fromValue ('flag', 'reload')).toBe ('reload.as_bool().unwrap_or(false)');
        expect (rustDispatch.arg ('str', 0)).toBe ('args.get(0).and_then(crate::Value::as_text).as_deref().unwrap_or_default()');
    });
});
