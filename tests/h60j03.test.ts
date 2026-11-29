import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

const TYPES: { [name: string]: string } = { rateKey: 'String', data: 'java.util.List<Object>', objData: 'Object' };
const run = (body: string): string => {
    const t: any = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
    t.javaTranspiler.javaDeclaredLocalTypeResolver = (declaration: any) => TYPES[declaration.name?.text];
    return t.transpileJava(
        "type Dict = { [key: string]: any };\n" +
        "class T {\n" +
        "    safeString (o: any, k: any): string { return undefined; }\n" +
        "    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n" +
        "    extend (a: any, b: any): Dict { return a; }\n" +
        "    shrink (a: any) { }\n" +
        body +
        "}\n").content;
};

const reduce = (write: string) =>
    "    reduce (fees: any): Dict {\n" +
    "        const reduced: Dict = {};\n" +
    "        for (let i = 0; i < fees.length; i++) {\n" +
    "            const fee = fees[i];\n" +
    "            const code = this.safeString (fee, 'currency');\n" +
    "            const feeCurrencyCode = (code !== undefined) ? code : i.toString ();\n" +
    "            const rate = this.safeString (fee, 'rate');\n" +
    "            if (!(feeCurrencyCode in reduced)) {\n" +
    "                reduced[feeCurrencyCode] = {};\n" +
    "            }\n" +
    "            const rateKey: string = (rate === undefined) ? '' : rate;\n" +
    "            const newRateFee: Dict = { 'currency': code };\n" +
    write +
    "        }\n" +
    "        return Object.values (reduced);\n" +
    "    }\n";

const loop = (name: string, bound: string, before: string, write: string) =>
    "    merge (response: Dict, codes: Dict[]) {\n" +
    `        const ${name} = this.safeList (response, 'list', []);\n` +
    `        for (let i = 0; i < ${bound}.length; i++) {\n` +
    before +
    `            ${write}\n` +
    "        }\n" +
    `        return ${name};\n` +
    "    }\n";

describe('h60-J03 java element writes', () => {
    test('a fresh map stored under a String key of a row-container row prints the put on the typed row', () => {
        const out = run(reduce("            reduced[feeCurrencyCode][rateKey] = newRateFee;\n"));
        expect(out).toContain('reduced.get(feeCurrencyCode).put(rateKey, newRateFee);');
        expect(out).not.toContain('Helpers.addElementToObject(');
    });
    test('a value that may be null keeps the helper', () => {
        const out = run(reduce("            reduced[feeCurrencyCode][rateKey] = fee;\n"));
        expect(out).toMatch(/Helpers\.addElementToObject\(.*rateKey, fee\);/);
    });
    test('a key that is not a String-declared name keeps the helper', () => {
        const out = run(reduce("            reduced[feeCurrencyCode][rate] = newRateFee;\n"));
        expect(out).toMatch(/Helpers\.addElementToObject\(.*rate, newRateFee\);/);
    });
    test('a counter write inside the loop bounded by the list length prints List.set', () => {
        const out = run(loop('data', 'data', '', 'data[i] = this.extend (data[i], codes[i]);'));
        expect(out).toMatch(/\n\s+data\.set\(i, this\.extend\(/);
        expect(out).not.toContain('Helpers.addElementToObject(');
    });
    test('a loop bounded by another list keeps the helper (the helper appends at size)', () => {
        const out = run(loop('data', 'codes', '', 'data[i] = this.extend (data[i], codes[i]);'));
        expect(out).toContain('Helpers.addElementToObject(data, i, ');
    });
    test('a list handed to a call before the write keeps the helper', () => {
        const out = run(loop('data', 'data', '            this.shrink (data);\n', 'data[i] = this.extend (data[i], codes[i]);'));
        expect(out).toContain('Helpers.addElementToObject(data, i, ');
    });
    test('a receiver that is not a declared list keeps the helper', () => {
        const out = run(loop('objData', 'objData', '', 'objData[i] = this.extend (objData[i], codes[i]);'));
        expect(out).toContain('Helpers.addElementToObject(objData, i, ');
    });
    test('a write under a nested loop keeps the helper', () => {
        const out = run(loop('data', 'data', '', 'for (let j = 0; j < codes.length; j++) { data[i] = codes[j]; }'));
        expect(out).toContain('Helpers.addElementToObject(data, i, ');
    });
});
