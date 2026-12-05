import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

// `this.ohlcvs[s][k]` read right after a native row put under the same s: the put dereferenced the row, so the read is the row's own get
describe('h59j02: ohlcvs row read after a native row put', () => {
    let out: string;
    beforeAll(() => {
        const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h59j02-'));
        try {
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'base'), { recursive: true });
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'pro'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'ts', 'src', 'base', 'Exchange.ts'),
                'type Dict = { [key: string]: any };\n'
                + 'export class Cache { constructor (n: number) {} }\n'
                + 'export default class Exchange {\n'
                + '    ohlcvs: { [key: string]: { [key: string]: any } } = {};\n'
                + '    safeDict (obj: any, key: any, defaultValue: any = undefined): Dict { return defaultValue; }\n'
                + '    pause (): Promise<void> { return undefined; }\n'
                + '}\n');
            const file = path.join(dir, 'ts', 'src', 'pro', 'probe.ts');
            fs.writeFileSync(file,
                'import Exchange, { Cache } from \'../base/Exchange\';\n'
                + 'class Probe extends Exchange {\n'
                + '    afterPut (symbol: string, timeframe: string) {\n'
                + '        this.ohlcvs[symbol][timeframe] = new Cache (5);\n'
                + '        const cache = this.ohlcvs[symbol][timeframe];\n'
                + '        return cache;\n'
                + '    }\n'
                + '    noPut (symbol: string, timeframe: string) {\n'
                + '        const cache = this.ohlcvs[symbol][timeframe];\n'
                + '        return cache;\n'
                + '    }\n'
                + '    nullablePut (symbol: string, timeframe: string, v: Cache | undefined) {\n'
                + '        this.ohlcvs[symbol][timeframe] = v;\n'
                + '        const cache = this.ohlcvs[symbol][timeframe];\n'
                + '        return cache;\n'
                + '    }\n'
                + '    otherRow (symbol: string, other: string, timeframe: string) {\n'
                + '        this.ohlcvs[other][timeframe] = new Cache (5);\n'
                + '        const cache = this.ohlcvs[symbol][timeframe];\n'
                + '        return cache;\n'
                + '    }\n'
                + '    rowDropped (symbol: string, timeframe: string) {\n'
                + '        this.ohlcvs[symbol][timeframe] = new Cache (5);\n'
                + '        delete this.ohlcvs[symbol];\n'
                + '        const cache = this.ohlcvs[symbol][timeframe];\n'
                + '        return cache;\n'
                + '    }\n'
                + '    anyKey (symbol: string, timeframe: any) {\n'
                + '        this.ohlcvs[symbol][timeframe] = new Cache (5);\n'
                + '        const cache = this.ohlcvs[symbol][timeframe];\n'
                + '        return cache;\n'
                + '    }\n'
                + '}\n');
            out = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } }).transpileJavaByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    const method = (name: string): string => {
        const start = out.indexOf(' ' + name + '(');
        return out.slice(start, out.indexOf('\n    }', start));
    };
    test('the read after a native row put is the row get', () => {
        expect(method('afterPut')).toContain('cache = ((java.util.Map<?, ?>)this.ohlcvs.get(symbol)).get(timeframe);');
        expect(method('afterPut')).not.toContain('Helpers.GetValue(');
    });
    test('no earlier put keeps the helper', () => {
        expect(method('noPut')).toContain('Helpers.GetValue(');
    });
    test('a put that keeps the write helper is no proof of the row', () => {
        expect(method('nullablePut')).toContain('Helpers.addElementToObject(');
        expect(method('nullablePut')).toContain('Helpers.GetValue(');
    });
    test('a put under another row keeps the helper', () => {
        expect(method('otherRow')).toContain('Helpers.GetValue(');
    });
    test('a row deleted after the put keeps the helper', () => {
        expect(method('rowDropped')).toContain('Helpers.GetValue(');
    });
    test('a key not proven a string keeps the helper', () => {
        expect(method('anyKey')).toContain('Helpers.GetValue(');
    });
});

// `this.events[keys[i]]` in the prediction base: the field is a declared Map<String, Object> and the key a String list read at a counter
describe('h59j02: prediction events cache read keyed by a counter-read key list', () => {
    let out: string;
    let venue: string;
    beforeAll(() => {
        const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h59j02e-'));
        try {
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'base'), { recursive: true });
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'prediction'), { recursive: true });
            const file = path.join(dir, 'ts', 'src', 'base', 'PredictionExchange.ts');
            fs.writeFileSync(file,
                'interface Dictionary<T> { [key: string]: T }\n'
                + 'export default class PredictionExchange {\n'
                + '    events: Dictionary<any> | undefined = undefined;\n'
                + '    other: Dictionary<any> | undefined = undefined;\n'
                + '    counterKey (): any[] {\n'
                + '        const result: any[] = [];\n'
                + '        const keys = Object.keys (this.events);\n'
                + '        for (let i = 0; i < keys.length; i++) {\n'
                + '            const event = this.events[keys[i]];\n'
                + '            result.push (event);\n'
                + '        }\n'
                + '        return result;\n'
                + '    }\n'
                + '    otherField (): any[] {\n'
                + '        const result: any[] = [];\n'
                + '        const keys = Object.keys (this.other);\n'
                + '        for (let i = 0; i < keys.length; i++) {\n'
                + '            const event = this.other[keys[i]];\n'
                + '            result.push (event);\n'
                + '        }\n'
                + '        return result;\n'
                + '    }\n'
                + '    anyKeys (keys: any, n: number): any[] {\n'
                + '        const result: any[] = [];\n'
                + '        for (let i = 0; i < n; i++) {\n'
                + '            const event = this.events[keys[i]];\n'
                + '            result.push (event);\n'
                + '        }\n'
                + '        return result;\n'
                + '    }\n'
                + '    callKey (keys: string[]): any {\n'
                + '        const event = this.events[keys.pop ()];\n'
                + '        return event;\n'
                + '    }\n'
                + '}\n');
            const venueFile = path.join(dir, 'ts', 'src', 'prediction', 'probe.ts');
            fs.writeFileSync(venueFile,
                'interface Dictionary<T> { [key: string]: T }\n'
                + 'class Probe {\n'
                + '    events: Dictionary<any> | undefined = undefined;\n'
                + '    ownField (): any[] {\n'
                + '        const result: any[] = [];\n'
                + '        const keys = Object.keys (this.events);\n'
                + '        for (let i = 0; i < keys.length; i++) {\n'
                + '            const event = this.events[keys[i]];\n'
                + '            result.push (event);\n'
                + '        }\n'
                + '        return result;\n'
                + '    }\n'
                + '}\n');
            out = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } }).transpileJavaByPath(file).content;
            venue = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } }).transpileJavaByPath(venueFile).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    const method = (text: string, name: string): string => {
        const start = text.indexOf(' ' + name + '(');
        return text.slice(start, text.indexOf('\n    }', start));
    };
    test('the read is the null-guarded map get', () => {
        expect(method(out, 'counterKey')).toMatch(/eventVar = \(this\.events == null \|\| (\(.+\)) == null \? null : this\.events\.get\(\1\)\);/);
        expect(method(out, 'counterKey')).not.toContain('Helpers.GetValue(');
    });
    test('another field keeps the helper', () => {
        expect(method(out, 'otherField')).toContain('Helpers.GetValue(this.other, ');
    });
    test('a key list the checker does not type keeps the helper', () => {
        expect(method(out, 'anyKeys')).toContain('Helpers.GetValue(this.events, ');
    });
    test('a call-borne key keeps the helper', () => {
        expect(method(out, 'callKey')).toContain('Helpers.GetValue(this.events, ');
    });
    test('a same-named field outside the prediction base keeps the helper', () => {
        expect(method(venue, 'ownField')).toContain('Helpers.GetValue(this.events, ');
    });
});
