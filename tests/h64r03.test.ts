import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));
jest.setTimeout(120000);

const base: Record<string, string> = {
    'ts/src/base/ws/Client.ts': [
        'export default class Client {',
        '    url: string;',
        '    subscriptions: any;',
        '    futures: any;',
        '    resolve (result: any, messageHash: string): any { return result; }',
        '    reject (result: any, messageHash: string = undefined): any { return result; }',
        '    reusableFuture (messageHash: string): any { return messageHash; }',
        '}',
        '',
    ].join('\n'),
    'ts/src/base/Exchange.ts': [
        'import Client from \'./ws/Client.js\';',
        'export default class Exchange {',
        '    client (url: string): Client { return new Client (); }',
        '    safeDict (o: any, k: any, d: any = undefined): any { return o[k]; }',
        '    safeString (o: any, k: any, d: any = undefined): string { return o[k]; }',
        '    safeInteger (o: any, k: any, d: any = undefined): number { return o[k]; }',
        '    async fetchKey (): Promise<any> { return {}; }',
        '}',
        '',
    ].join('\n'),
};

const emit = (body: string[]): string => {
    const venue = [
        'import Exchange from \'../base/Exchange.js\';',
        'export default class venue extends Exchange {',
        '    async authenticate (url: string) {',
        '        const client = this.client (url);',
        ...body.map ((l) => '        ' + l),
        '    }',
        '}',
        '',
    ].join('\n');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h64r03-'));
    for (const [rel, text] of Object.entries({ ...base, 'ts/src/pro/venue.ts': venue })) {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), text);
    }
    const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } } as any);
    const out = t.transpileRustByPath(path.join(root, 'ts/src/pro/venue.ts')).content;
    fs.rmSync(root, { recursive: true, force: true });
    return out;
};
const lead = [
    'const future = client.reusableFuture (\'flight\');',
    'const response = await this.fetchKey ();',
    'client.subscriptions[\'authenticated\'] = { \'key\': this.safeString (response, \'data\') };',
    'await future;',
];
const BOXED = /get_value\(&?client, &Value::Str\("subscriptions"|safeDict\(client\.subscriptions/;
const LIVE = /\.get_subscription\(/;

describe('a subscriptions entry read through safeDict after a write or an await is the handle\'s live keyed read', () => {
    test('positive: a literal key under a keyed scalar reader', () => {
        const out = emit([ ...lead, 'return this.safeString (this.safeDict (client.subscriptions, \'authenticated\'), \'key\');' ]);
        expect(out).toMatch(/\.get_subscription\("authenticated"\)/);
        expect(out).not.toMatch(BOXED);
    });
    test('positive: a string local key', () => {
        const out = emit([ 'const name = \'authenticated\';', ...lead, 'return this.safeInteger (this.safeDict (client.subscriptions, name), \'expires\');' ]);
        expect(out).toMatch(/\.get_subscription\(name\.as_str\(\)\)/);
        expect(out).not.toMatch(BOXED);
    });
    test('negative: the entry bound or returned whole keeps the map filter', () => {
        expect(emit([ ...lead, 'return this.safeDict (client.subscriptions, \'authenticated\');' ])).not.toMatch(LIVE);
        expect(emit([ ...lead, 'const entry = this.safeDict (client.subscriptions, \'authenticated\');', 'return this.safeString (entry, \'key\');' ])).not.toMatch(LIVE);
    });
    test('negative: a default entry keeps the reader (a missing key answers the default)', () => {
        expect(emit([ ...lead, 'return this.safeString (this.safeDict (client.subscriptions, \'authenticated\', {}), \'key\');' ])).not.toMatch(LIVE);
    });
    test('negative: an index or computed outer key keeps the reader (a list or string entry would answer it)', () => {
        expect(emit([ ...lead, 'return this.safeString (this.safeDict (client.subscriptions, \'authenticated\'), \'0\');' ])).not.toMatch(LIVE);
        expect(emit([ 'const field = url + \'k\';', ...lead, 'return this.safeString (this.safeDict (client.subscriptions, \'authenticated\'), field);' ])).not.toMatch(LIVE);
    });
    test('negative: a read the snapshot still serves keeps its borrowed field', () => {
        const out = emit([ 'return this.safeString (this.safeDict (client.subscriptions, \'authenticated\'), \'key\');' ]);
        expect(out).not.toMatch(LIVE);
        expect(out).toMatch(/\.subscriptions/);
    });
    test('negative: the field replaced whole keeps the boxed read', () => {
        expect(emit([ 'client.subscriptions = {};', ...lead, 'return this.safeString (this.safeDict (client.subscriptions, \'authenticated\'), \'key\');' ])).not.toMatch(LIVE);
    });
});
