import { Transpiler } from '../src/transpiler';
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };

describe ('h63c03 a destructuring holder the build layer types as a value tuple', () => {
    let root: string;
    let out: string;

    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h63c03-'));
        const base = path.join (root, 'ts', 'src', 'base', 'Exchange.ts');
        const venue = path.join (root, 'ts', 'src', 'a.ts');
        fs.mkdirSync (path.dirname (base), { recursive: true });
        fs.writeFileSync (base,
            'export class Exchange {\n'
            + '    signThree (x: any): any[] { return [ 1, x, x ]; }\n'
            + '    signTwo (x: any): any[] { return [ 1, x ]; }\n'
            + '    signNamed (x: any): any[] { return [ 1, x ]; }\n'
            + '    signList (x: any): any[] { return [ 1, x ]; }\n'
            + '    plain (x: any): any[] { return [ 1, x ]; }\n'
            + '    use (a: any, b: any): any { return a; }\n'
            + '}\n');
        fs.writeFileSync (venue,
            "import { Exchange } from './base/Exchange';\n"
            + 'export class A extends Exchange {\n'
            + '    three (x: any) { const [ kind, info, message ] = this.signThree (x); return this.use (kind, this.use (info, message)); }\n'
            + '    prefix (x: any) { const [ kindP, infoP ] = this.signThree (x); return this.use (kindP, infoP); }\n'
            + '    skipped (x: any) { const [ , infoS ] = this.signThree (x); return infoS; }\n'
            + '    assigned (x: any) { let kindA = undefined; let infoA = undefined; [ kindA, infoA ] = this.signThree (x); return this.use (kindA, infoA); }\n'
            + '    tooMany (x: any) { const [ k2, i2, m2 ] = this.signTwo (x); return this.use (k2, this.use (i2, m2)); }\n'
            + '    named (x: any) { const [ k3, i3 ] = this.signNamed (x); return this.use (k3, i3); }\n'
            + '    list (x: any) { const [ k4, i4 ] = this.signList (x); return this.use (k4, i4); }\n'
            + '    untyped (x: any) { const [ k5, i5 ] = this.plain (x); return this.use (k5, i5); }\n'
            + '}\n');
        const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
        const holders: any = { 'signThree': '(byte, string, string?)', 'signTwo': '(byte, string)', 'signNamed': '(int Offset, int Length)', 'signList': 'IList<object>' };
        // the embedding build layer's record of the hand-written return types
        t.csharpTranspiler.csharpDestructuringTempType = (n: any) => holders[n?.expression?.name?.text];
        t.csharpTranspiler.csharpDestructuringTempNeedsCast = (n: any) => n?.expression?.name?.text === 'signList';
        t.setSharedProgram ([ venue ]);
        out = t.transpileCSharpByPath (venue).content;
        t.setSharedProgram ([]);
    });

    afterAll (() => {
        fs.rmSync (root, { recursive: true, force: true });
    });

    test ('every slot is declared with its tuple element type and read as .ItemN', () => {
        expect (out).toContain ('(byte, string, string?) kindinfomessageVariable = this.signThree(x);');
        expect (out).toContain ('byte kind = kindinfomessageVariable.Item1;');
        expect (out).toContain ('string info = kindinfomessageVariable.Item2;');
        expect (out).toContain ('string? message = kindinfomessageVariable.Item3;');
    });
    test ('a pattern shorter than the tuple reads its leading slots', () => {
        expect (out).toContain ('(byte, string, string?) kindPinfoPVariable = this.signThree(x);');
        expect (out).toContain ('byte kindP = kindPinfoPVariable.Item1;');
        expect (out).toContain ('string infoP = kindPinfoPVariable.Item2;');
    });
    test ('a skipped slot keeps the index of the later ones', () => {
        expect (out).toContain ('string infoS = infoSVariable.Item2;');
        expect (out).not.toContain ('infoSVariable.Item1');
    });
    test ('a destructuring assignment writes each target from .ItemN', () => {
        expect (out).toContain ('(byte, string, string?) kindAinfoAVariable = this.signThree(x);');
        expect (out).toContain ('kindA = kindAinfoAVariable.Item1;');
        expect (out).toContain ('infoA = kindAinfoAVariable.Item2;');
    });
    test ('a pattern longer than the tuple keeps the untyped holder', () => {
        expect (out).toContain ('var k2i2m2Variable = this.signTwo(x);');
        expect (out).toContain ('var m2 = ((IList<object>) k2i2m2Variable)[2];');
    });
    test ('a tuple with named elements keeps the untyped holder', () => {
        expect (out).toContain ('var k3i3Variable = this.signNamed(x);');
        expect (out).toContain ('var i3 = ((IList<object>) k3i3Variable)[1];');
    });
    test ('a list holder keeps its indexed reads', () => {
        expect (out).toContain ('IList<object> k4i4Variable = (IList<object>)this.signList(x);');
        expect (out).toContain ('var i4 = k4i4Variable[1];');
    });
    test ('a call the build layer does not name keeps the untyped holder', () => {
        expect (out).toContain ('var k5i5Variable = this.plain(x);');
        expect (out).toContain ('var k5 = ((IList<object>) k5i5Variable)[0];');
    });
});
