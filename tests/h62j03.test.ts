import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// `this.<owner store>[k] = v` with k a String-declared name prints the store's own put
describe('java owner store write under a String-declared key', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h62j03');
    const BASE = path.join(TMP, 'ts', 'src', 'base', 'Exchange.ts');
    const VENUE = path.join(TMP, 'ts', 'src', 'probe.ts');
    const print = (stores: string[], keyType: string | undefined) => {
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        const printer: any = (t as any).javaTranspiler;
        printer.javaOwnerStoreFields = new Set(stores);
        printer.javaDeclaredLocalTypeResolver = (d: any) => (d?.name?.text === 'name' ? keyType : undefined);
        return t.transpileJavaByPath(VENUE).content as string;
    };
    beforeAll(() => {
        fs.mkdirSync(path.dirname(BASE), { recursive: true });
        fs.writeFileSync(BASE,
            'type Dictionary<T> = { [key: string]: T };\n' +
            'export class Exchange {\n' +
            '    options: Dictionary<any> = {};\n' +
            '    balance: Dictionary<any> = {};\n' +
            '    safeString (o: any, k: any, d: string): string { return d; }\n' +
            '}\n');
        fs.writeFileSync(VENUE,
            'import { Exchange } from \'./base/Exchange.js\';\n' +
            'export default class probe extends Exchange {\n' +
            '    copyNamed (source: Exchange, names: any[], value: any) {\n' +
            '        for (let i = 0; i < names.length; i++) {\n' +
            '            const name = this.safeString (names, i, \'\');\n' +
            '            this.options[name] = value;\n' +
            '            this.balance[name] = value;\n' +
            '            this.options[names[i]] = value;\n' +
            '        }\n' +
            '    }\n' +
            '    storeNamed (name: string, value: any) {\n' +
            '        this.options[name] = value;\n' +
            '    }\n' +
            '}\n');
    });
    afterAll(() => { fs.rmSync(TMP, { recursive: true, force: true }); });

    test('a String-declared key on the owner store prints put', () => {
        const out = print(['options'], 'String');
        const body = out.slice(out.indexOf('copyNamed('), out.indexOf('storeNamed('));
        expect(body).toContain('this.options.put(name, value)');
        expect(body).not.toContain('Helpers.addElementToObject(this.options, name, value)');
    });

    test('a key declared Object keeps the helper', () => {
        const out = print(['options'], 'Object');
        expect(out).toContain('Helpers.addElementToObject(this.options, name, value)');
    });

    test('an undeclared key keeps the helper', () => {
        const out = print(['options'], undefined);
        expect(out).not.toContain('this.options.put(name, value)');
    });

    test('a field that is not an owner store keeps the helper for a nullable value', () => {
        const out = print(['options'], 'String');
        expect(out).not.toContain('this.balance.put(name, value)');
        expect(out).toContain('Helpers.addElementToObject(this.balance, name, value)');
    });

    test('without a store table the field keeps the helper', () => {
        const out = print([], 'String');
        expect(out).not.toContain('this.options.put(name, value)');
    });

    test('a String parameter key keeps the helper', () => {
        const out = print(['options'], 'String');
        const body = out.slice(out.indexOf('storeNamed('));
        expect(body).toContain('Helpers.addElementToObject(this.options, name, value)');
        expect(body).not.toContain('this.options.put(name, value)');
    });

    test('an element-read key keeps the helper', () => {
        const out = print(['options'], 'String');
        expect(out).toMatch(/Helpers\.addElementToObject\(this\.options, .*names.*, value\)/);
    });
});
