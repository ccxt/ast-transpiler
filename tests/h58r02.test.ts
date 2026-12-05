import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// `Object.keys (c)` of a `const c: Dict = this.extend ({}, x)` copy in a ws venue file: the copy's own keys, `x` lent.
describe('rust Object.keys on an extend copy of a ws subscription dict', () => {
    const BASE = [
        'export interface Dict { [key: string]: any }',
        'export default class Exchange {',
        '    safeDict (o: any, k: any, d: any = undefined): any { return o[k]; }',
        '    extend (...args: any[]): any { return Object.assign ({}, ...args); }',
        '    deepExtend (...args: any[]): any { return Object.assign ({}, ...args); }',
        '}',
        '',
    ].join('\n');
    const setup = (body: string, dir: string = 'pro') => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h58r02-'));
        fs.mkdirSync(path.join(tmp, 'ts', 'src', 'base'), { recursive: true });
        fs.mkdirSync(path.join(tmp, 'ts', 'src', dir), { recursive: true });
        fs.writeFileSync(path.join(tmp, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
        const venue = path.join(tmp, 'ts', 'src', dir, 'venue.ts');
        fs.writeFileSync(venue, [ "import Exchange from '../base/Exchange.js';", 'interface Dict { [key: string]: any }', 'export default class venue extends Exchange {', `    ${body}`, '}', '' ].join('\n'));
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        const out = t.transpileRustByPath(venue).content;
        fs.rmSync(tmp, { recursive: true, force: true });
        return out;
    };

    test('a safeDict read copied into a Dict local lists the copy and lends the read', () => {
        const out = setup("count (client: any): number { const subs = this.safeDict (client.subscriptions, 'k', {}); subs['a'] = 1; const copy: Dict = this.extend ({}, subs); const keys = Object.keys (copy); return keys.length; }");
        expect(out).toContain('copy.keys().cloned().map(Value::from).collect()');
        expect(out).toContain('&[&subs]');
        expect(out).not.toContain('subs.clone()');
        expect(out).not.toContain('object_keys(');
    });

    test('a reassigned `{}` local copied into a Dict local', () => {
        const out = setup("count (client: any): number { let sub: Dict = {}; if (client !== undefined) { sub = this.safeDict (client.subscriptions, 'k'); } const copy: Dict = this.extend ({}, sub); const keys = Object.keys (copy); return keys.length; }");
        expect(out).toContain('copy.keys().cloned().map(Value::from).collect()');
        expect(out).toContain('&[&sub]');
        expect(out).not.toContain('object_keys(');
    });

    test('negative: the read itself keeps the helper (it may carry the ws tag keys)', () => {
        const out = setup("count (client: any): number { const subs = this.safeDict (client.subscriptions, 'k', {}); subs['a'] = 1; const keys = Object.keys (subs); return keys.length; }");
        expect(out).toContain('object_keys(&subs)');
    });

    test('negative: an unannotated copy keeps the helper', () => {
        const out = setup("count (client: any): number { const subs = this.safeDict (client.subscriptions, 'k', {}); subs['a'] = 1; const copy = this.extend ({}, subs); const keys = Object.keys (copy); return keys.length; }");
        expect(out).toContain('object_keys(&copy)');
    });

    test('negative: a deepExtend copy keeps the helper', () => {
        const out = setup("count (client: any): number { const subs = this.safeDict (client.subscriptions, 'k', {}); subs['a'] = 1; const copy: Dict = this.deepExtend ({}, subs); const keys = Object.keys (copy); return keys.length; }");
        expect(out).toContain('object_keys(&copy)');
    });

    test('negative: a parameter operand is not lent by this rule', () => {
        const out = setup('count (subs: any): number { const copy: Dict = this.extend ({}, subs); const keys = Object.keys (copy); return keys.length; }');
        expect(out).not.toContain('&[&subs]');
    });

    test('negative: a prediction venue file keeps the helper', () => {
        const out = setup("count (client: any): number { const subs = this.safeDict (client.subscriptions, 'k', {}); subs['a'] = 1; const copy: Dict = this.extend ({}, subs); const keys = Object.keys (copy); return keys.length; }", 'prediction');
        expect(out).toContain('object_keys(&copy)');
    });
});
