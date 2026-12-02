import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

// a map entry of the ws client handle's `subscriptions` snapshot (a typed `Dict` field) is read off the field
const files: Record<string, string> = {
    'ts/src/base/ws/Client.ts': 'export default class Client {\n    url: string;\n    subscriptions: any;\n    futures: any;\n}\n',
    'ts/src/base/Exchange.ts': "import Client from './ws/Client.js';\nexport interface Dict { [key: string]: any }\nexport type Str = string | undefined;\n" +
        'export default class Exchange {\n    client (url: string): Client { return new Client (); }\n    hold (x: any): any { return x; }\n    async later (): Promise<any> { return 1; }\n' +
        '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n}\n',
    'ts/src/pro/venue.ts': "import Exchange from '../base/Exchange.js';\nimport Client from '../base/ws/Client.js';\nimport type { Dict, Str } from '../base/Exchange.js';\n" +
        'export default class venue extends Exchange {\n' +
        "    handleOpt (client: Client, message: Dict) {\n        const id = this.safeString (message, 'i');\n        const optRead = this.safeDict (client.subscriptions, id);\n        return (optRead !== undefined) ? this.safeString (optRead, 'px') : undefined;\n    }\n" +
        "    handleConcat (client: Client, message: Dict) {\n        const id = this.safeString (message, 'i');\n        const catRead = this.safeDict (client.subscriptions, 'subscription:' + id);\n        return (catRead !== undefined) ? this.safeString (catRead, 'px') : undefined;\n    }\n" +
        "    handleLiteral (client: Client, message: Dict) {\n        const litRead = this.safeDict (client.subscriptions, 'orders');\n        return (litRead !== undefined) ? this.safeString (litRead, 'px') : undefined;\n    }\n" +
        "    handleBoxed (client: Client, message: Dict) {\n        const id = this.safeString (message, 'i');\n        const boxedRead = this.safeDict (client.subscriptions, this.hold (id));\n        return (boxedRead !== undefined) ? this.safeString (boxedRead, 'px') : undefined;\n    }\n" +
        "    handleDefaulted (client: Client, message: Dict) {\n        const id = this.safeString (message, 'i');\n        const dfltRead = this.safeDict (client.subscriptions, id, { 'a': 1 });\n        return this.safeString (dfltRead, 'px');\n    }\n" +
        "    handleHanded (client: Client, key: string) {\n        delete client.subscriptions[key];\n        this.hold (client);\n        const handedRead = this.safeDict (client.subscriptions, key);\n        return (handedRead !== undefined) ? this.safeString (handedRead, 'px') : undefined;\n    }\n" +
        "    handleOther (client: Client, message: Dict) {\n        const id = this.safeString (message, 'i');\n        const otherRead = this.safeDict (message, id);\n        return (otherRead !== undefined) ? this.safeString (otherRead, 'px') : undefined;\n    }\n" +
        "    handleRow (client: Client, message: Dict) {\n        const rowRead = this.safeDict (this.safeList (message, 'data'), 0);\n        return (rowRead !== undefined) ? this.safeString (rowRead, 'px') : undefined;\n    }\n" +
        "    handleRowKey (client: Client, message: Dict) {\n        const rowKeyRead = this.safeDict (this.safeList (message, 'data'), 'a');\n        return (rowKeyRead !== undefined) ? this.safeString (rowKeyRead, 'px') : undefined;\n    }\n" +
        '}\n',
    'ts/src/prediction/pvenue.ts': "import Exchange from '../base/Exchange.js';\nimport type { Dict, Str } from '../base/Exchange.js';\n" +
        'export default class pvenue extends Exchange {\n' +
        "    pick (params = {}) {\n        const id = this.safeString (params, 'id');\n        const byId = this.safeDict (params, 'responses');\n        if (byId !== undefined) {\n            const keyed = this.safeDict (byId, id);\n            if (keyed !== undefined) {\n                return keyed;\n            }\n        }\n        return undefined;\n    }\n" +
        "    pickBoxed (id: Str, params = {}) {\n        const byIdB = this.safeDict (params, 'responses');\n        if (byIdB !== undefined) {\n            const keyedB = this.safeDict (byIdB, this.hold (id));\n            if (keyedB !== undefined) {\n                return keyedB;\n            }\n        }\n        return undefined;\n    }\n" +
        '}\n',
};

describe ('rust pro: an entry map of the client handle subscriptions is read off the typed field', () => {
    let output = '';
    beforeAll (() => {
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h99r03-'));
        for (const [ rel, text ] of Object.entries (files)) {
            fs.mkdirSync (path.dirname (path.join (root, rel)), { recursive: true });
            fs.writeFileSync (path.join (root, rel), text);
        }
        const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        output = t.transpileRustByPath (path.join (root, 'ts/src/pro/venue.ts')).content;
        output += t.transpileRustByPath (path.join (root, 'ts/src/prediction/pvenue.ts')).content;
        if (process.env.H99R03_DUMP) fs.writeFileSync (process.env.H99R03_DUMP, output);
        fs.rmSync (root, { recursive: true, force: true });
    });
    const line = (name: string): string => output.split ('\n').find ((l) => new RegExp ('let (mut )?' + name + '\\b').test (l)) ?? '';
    test ('positive: an optional string key reads the entry natively (fails on the base printer)', () => {
        expect (line ('optRead')).toMatch (/\(if let Some\(Value::Dict\(__m\)\) = (?:__ch|\(client\))\.subscriptions\.get\(id\.as_deref\(\)\.unwrap_or\("null"\)\) \{ Some\(std::sync::Arc::clone\(__m\)\) \} else \{ None \}\)/);
    });
    test ('positive: a concatenated key reads the entry natively (fails on the base printer)', () => {
        expect (line ('catRead')).toMatch (/\(if let Some\(Value::Dict\(__m\)\) = (?:__ch|\(client\))\.subscriptions\.get\(format!\(.+\)\.as_str\(\)\) \{ Some\(std::sync::Arc::clone\(__m\)\) \} else \{ None \}\)/);
    });
    test ('negative: a literal key keeps its reader', () => {
        expect (line ('litRead')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('negative: a boxed key keeps the reader', () => {
        expect (line ('boxedRead')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('negative: a non-empty default keeps the reader', () => {
        expect (line ('dfltRead')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('negative: a read after the client was handed off keeps the live read', () => {
        expect (line ('handedRead')).not.toContain ('if let Some(Value::Dict(__m))');
    });
    test ('positive: a row of a message list field is read off the list (fails on the base printer)', () => {
        expect (line ('rowRead')).toContain ('(match message.get("data") { Some(Value::Arr(__l)) => match __l.get(0) { Some(Value::Dict(__m)) => Some(std::sync::Arc::clone(__m)), _ => None }, _ => None })');
    });
    test ('negative: a string key on the list field keeps the reader', () => {
        expect (line ('rowKeyRead')).not.toContain ('Some(Value::Arr(__l))');
    });
    test ('positive: an entry of an optional map local is read natively in the prediction tier (fails on the base printer)', () => {
        expect (line ('keyed')).toContain ('(if let Some(__d) = &byId { if let Some(Value::Dict(__m)) = __d.get(id.as_deref().unwrap_or("null")) { Some(std::sync::Arc::clone(__m)) } else { None } } else { None })');
    });
    test ('negative: a boxed key on the optional map keeps the reader', () => {
        expect (line ('keyedB')).not.toContain ('if let Some(__d)');
    });
    test ('negative: another receiver keeps the reader', () => {
        expect (line ('otherRead')).not.toContain ('.subscriptions.get(');
    });
});
