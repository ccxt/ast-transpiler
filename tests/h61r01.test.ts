import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// A list parameter read only by `.length`, `xs[i]` and base `this.safe*(xs, i)` readers borrows its slice, so `.length` is a native `len()`.
describe('rust list parameter read through base safe readers', () => {
    const FILES: Record<string, string> = {
        'ts/src/base/Exchange.ts': [
            'export interface Dict { [key: string]: any }',
            'export default class Exchange {',
            '    options: Dict = {};',
            '    safeString (obj: any, key: any, defaultValue: string = undefined): string { return obj[key]; }',
            '    safeDict (obj: any, key: any, defaultValue: Dict = undefined): Dict { return obj[key]; }',
            '    safeList (obj: any, key: any, defaultValue: any[] = undefined): any[] { return obj[key]; }',
            '}',
            '',
        ].join('\n'),
    };
    const emit = (body: string) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h61r01-'));
        const venue = [ "import Exchange from './base/Exchange.js';", "import type { Dict } from './base/Exchange.js';", 'export default class venue extends Exchange {', body, '}', '' ].join('\n');
        for (const [ rel, text ] of Object.entries({ ...FILES, 'ts/src/venue.ts': venue })) {
            fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
            fs.writeFileSync(path.join(root, rel), text);
        }
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        const out = t.transpileRustByPath(path.join(root, 'ts/src/venue.ts')).content;
        fs.rmSync(root, { recursive: true, force: true });
        return out;
    };
    const SHADOW = 'let rows = rows.as_array().unwrap_or(&__rows_empty);';

    test('positive: a counter-keyed safeDict read keeps the length native', () => {
        const out = emit([
            '    gen (rows: any[], tag: string): string {',
            "        let payload = '';",
            '        const rowsLength = rows.length;',
            '        for (let i = 0; i < rowsLength; i++) {',
            '            const order = this.safeDict (rows, i, {});',
            "            payload += tag + this.safeString (order, 'id', '');",
            '        }',
            '        return payload;',
            '    }',
        ].join('\n'));
        expect(out).toContain(SHADOW);
        expect(out).toContain('rowsLength: i64 = rows.len() as i64;');
        expect(out).not.toContain('get_array_length(');
    });
    test('positive: a literal-index safeList read and a loop-header length', () => {
        const out = emit([
            '    scan (rows: any[]): string {',
            "        let last = this.safeString (this.safeList (rows, 0), 0, '');",
            '        for (let i = 0; i < rows.length; i++) {',
            '            const level = this.safeList (rows, i);',
            "            last = this.safeString (level, 1, '');",
            '        }',
            '        return last;',
            '    }',
        ].join('\n'));
        expect(out).toContain(SHADOW);
        expect(out).toContain('i < (rows.len() as i64)');
        expect(out).not.toContain('get_array_length(');
    });
    test('negative: a list handed whole to a venue method keeps the box', () => {
        const out = emit([
            '    own (rows: any, i: number): string { return rows[i]; }',
            '    scan (rows: any[]): string {',
            "        let last = '';",
            '        for (let i = 0; i < rows.length; i++) {',
            '            last = this.own (rows, i);',
            '        }',
            '        return last;',
            '    }',
        ].join('\n'));
        expect(out).not.toContain(SHADOW);
    });
    test('negative: a string-keyed read (wrong kind of key) keeps the box', () => {
        const out = emit([
            '    scan (rows: any[], key: string): string {',
            '        const n = rows.length;',
            "        return this.safeString (rows, key, '') + n.toString ();",
            '    }',
        ].join('\n'));
        expect(out).not.toContain(SHADOW);
    });
    test('negative: a mutated or returned list keeps the box', () => {
        const pushed = emit([
            '    scan (rows: any[]): number {',
            '        rows.push (this.safeDict (rows, 0, {}));',
            '        return rows.length;',
            '    }',
        ].join('\n'));
        expect(pushed).not.toContain(SHADOW);
        const returned = emit([
            '    scan (rows: any[]): any[] {',
            '        if (rows.length === 0) {',
            '            return rows;',
            '        }',
            '        return this.safeList (rows, 0, []);',
            '    }',
        ].join('\n'));
        expect(returned).not.toContain(SHADOW);
    });
    test('negative: an untyped parameter (possibly nil or a dict) keeps the helper', () => {
        const out = emit([
            '    scan (rows: any): number {',
            '        const first = this.safeDict (rows, 0, {});',
            "        this.options['first'] = first;",
            '        return rows.length;',
            '    }',
        ].join('\n'));
        expect(out).not.toContain(SHADOW);
        expect(out).toContain('get_array_length(&rows)');
    });
});
