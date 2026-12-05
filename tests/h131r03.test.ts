import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

const base = [
    'export interface Dict { [key: string]: any }',
    'export default class Exchange {',
    '    safePosition (position: Dict): Dict { return position; }',
    '    safeValue (obj: any, key: any): any { return obj[key]; }',
    '}',
    '',
].join ('\n');

const testSrc = [
    "import Exchange from '../../base/Exchange.js';",
    'function helper (x: any) { return x; }',
    'function makePos () { return {}; }',
    'function testSafePositionDictTyping () {',
    '    const exchange = new Exchange ();',
    '    const pos1 = {',
    "        'marginMode': 'isolated',",
    "        'side': 'long',",
    "        'entryPrice': 1000,",
    "        'contractSize': 0.5,",
    '    };',
    '    const res1 = exchange.safePosition (pos1);',
    '    const emptyPos = {};',
    '    const resEmpty = exchange.safePosition (emptyPos);',
    '    // negative: also passed to another Value-taking helper -> stays Value',
    '    const posEscaped = { "side": "long" };',
    '    const resEscaped = exchange.safePosition (posEscaped);',
    '    helper (posEscaped);',
    '    // negative: let binding (reassignable) -> stays Value',
    '    let posLet = { "side": "long" };',
    '    const resLet = exchange.safePosition (posLet);',
    '    // negative: non-literal initializer -> stays Value',
    '    const posCall = makePos ();',
    '    const resCall = exchange.safePosition (posCall);',
    '    // negative: also passed to another method on exchange -> stays Value',
    '    const posRead = { "side": "long" };',
    '    const resRead = exchange.safePosition (posRead);',
    '    const sideVal = exchange.safeValue (posRead, "side");',
    '    // negative: shorthand property escape -> stays Value',
    '    const posShort = { "side": "long" };',
    '    const resShort = exchange.safePosition (posShort);',
    '    const wrapped = { posShort };',
    '    return [ res1, resEmpty, resEscaped, resLet, resCall, resRead, sideVal, resShort, wrapped ];',
    '}',
    'export default testSafePositionDictTyping;',
    '',
].join ('\n');

const root = fs.mkdtempSync (path.join (os.tmpdir (), 'astfx-rs-h131r03-'));
for (const [ rel, text ] of Object.entries ({ 'ts/src/base/Exchange.ts': base, 'ts/src/test/base/test.safePosition.ts': testSrc })) {
    fs.mkdirSync (path.dirname (path.join (root, rel)), { recursive: true });
    fs.writeFileSync (path.join (root, rel), text);
}
afterAll (() => fs.rmSync (root, { recursive: true, force: true }));

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

let out = '';
beforeAll (() => {
    const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    out = transpiler.transpileRustByPath (path.join (root, 'ts/src/test/base/test.safePosition.ts')).content;
});

describe ('H131-R03: rust test-tier concrete Dict typing for safePosition inputs', () => {
    test ('positive: const object literal passed only to exchange.safePosition types as ccxt::value::Dict', () => {
        expect (out).toMatch (/let (?:mut )?pos1: ccxt::value::Dict = std::sync::Arc::new\(\{/);
        expect (out).toMatch (/exchange\.safe(?:Position|_position)\(pos1\)/);
        expect (out).not.toContain ('pos1.into_dict()');
    });
    test ('positive: empty const object literal passed only to exchange.safePosition types as ccxt::value::Dict', () => {
        expect (out).toMatch (/let (?:mut )?emptyPos: ccxt::value::Dict = std::sync::Arc::new\(\{/);
        expect (out).toMatch (/exchange\.safe(?:Position|_position)\(emptyPos\)/);
    });
    test ('negative: literal escaping to another helper stays Value', () => {
        expect (out).toMatch (/let (?:mut )?posEscaped: Value = Value::Map\(\{/);
    });
    test ('negative: non-const let binding stays Value', () => {
        expect (out).toMatch (/let (?:mut )?posLet: Value = Value::Map\(\{/);
    });
    test ('negative: non-literal initializer stays Value', () => {
        expect (out).toMatch (/let (?:mut )?posCall: Value = makePos\(\);/);
    });
    test ('negative: literal also passed to another exchange method stays Value', () => {
        expect (out).toMatch (/let (?:mut )?posRead: Value = Value::Map\(\{/);
    });
    test ('negative: shorthand property escape stays Value', () => {
        expect (out).toMatch (/let (?:mut )?posShort: Value = Value::Map\(\{/);
    });
});
