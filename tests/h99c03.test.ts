import { Transpiler } from '../src/transpiler';
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };
const CACHE_MAP = 'IDictionary<string, ccxt.pro.ArrayCache>';

function build (root: string, declared: { [name: string]: string }): string {
    const base = path.join (root, 'ts', 'src', 'base', 'Exchange.ts');
    const venue = path.join (root, 'ts', 'src', 'pro', 'a.ts');
    fs.mkdirSync (path.dirname (base), { recursive: true });
    fs.mkdirSync (path.dirname (venue), { recursive: true });
    fs.writeFileSync (base,
        'export class ArrayCache extends Array { append (x: any) { this.push (x); } }\n'
        + 'export class ArrayCacheBySymbolBySide extends ArrayCache {}\n'
        + 'export interface Dictionary<T> { [key: string]: T }\n'
        + 'export class Exchange {\n'
        + '    positionsByType: Dictionary<ArrayCache> = {};\n'
        + '    plainByType: Dictionary<any> = {};\n'
        + '    safeValue (o: any, k: any, d: any = undefined): any { return d; }\n'
        + '    use (x: any): any { return x; }\n'
        + '}\n');
    fs.writeFileSync (venue,
        "import { Exchange, ArrayCacheBySymbolBySide } from '../base/Exchange';\n"
        + 'export class A extends Exchange {\n'
        + "    inline () { const key: string = 'swap'; return this.use (this.safeValue (this.positionsByType, key)); }\n"
        + "    indexed () { const key: string = 'swap'; const cache = this.positionsByType[key]; return this.use (cache); }\n"
        + "    viaSafe () { const key: string = 'swap'; const cache = this.safeValue (this.positionsByType, key); return this.use (cache); }\n"
        + "    lazy () { const key: string = 'swap'; let entry = this.safeValue (this.positionsByType, key); if (entry === undefined) { entry = new ArrayCacheBySymbolBySide (); this.positionsByType[key] = entry; } return this.use (entry); }\n"
        + "    escaped (other: any) { const key: string = 'swap'; let leaked = this.safeValue (this.positionsByType, key); if (leaked === undefined) { leaked = other; } return this.use (leaked); }\n"
        + "    literalKey () { return this.use (this.safeValue (this.positionsByType, 'swap')); }\n"
        + "    untypedKey (k: any) { return this.use (this.safeValue (this.positionsByType, k)); }\n"
        + "    withDefault () { const key: string = 'swap'; return this.use (this.safeValue (this.positionsByType, key, 1)); }\n"
        + "    otherMember () { const key: string = 'swap'; return this.use (this.safeValue (this.plainByType, key)); }\n"
        + '    reset () { this.positionsByType = {}; this.plainByType = {}; }\n'
        + '}\n');
    const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER, 'declaredBaseFieldTypes': declared } } as any);
    t.csharpTranspiler.csharpDeclaredMemberType = (owner: string, name: string) => ((owner === 'this' && declared[name] !== undefined) ? { 'type': declared[name], 'initializer': 'new X()', 'routed': false } : undefined);
    t.setSharedProgram ([ venue ]);
    const out = t.transpileCSharpByPath (venue).content;
    t.setSharedProgram ([]);
    return out;
}

function method (out: string, name: string): string {
    const at = out.indexOf (' ' + name + '(');
    const next = out.indexOf ('public virtual', at);
    return out.slice (at, next < 0 ? undefined : next);
}

describe ('h99c03 reads of a base member declared a dictionary of ws caches', () => {
    let root: string;
    let typed: string;
    let boxed: string;
    const READ = '(this.positionsByType != null && key != null && this.positionsByType.ContainsKey(key) ? this.positionsByType[key] : null)';

    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h99c03-'));
        typed = build (path.join (root, 'typed'), { 'positionsByType': CACHE_MAP, 'plainByType': 'IDictionary<string, object>' });
        boxed = build (path.join (root, 'boxed'), { 'positionsByType': 'IDictionary<string, object>', 'plainByType': 'IDictionary<string, object>' });
    });

    afterAll (() => {
        fs.rmSync (root, { recursive: true, force: true });
    });

    test ('safeValue with a string key prints the guarded dictionary read', () => {
        expect (method (typed, 'inline')).toContain ('this.use(' + READ + ')');
        expect (method (typed, 'inline')).not.toContain ('safeValue');
    });
    test ('an element read declares the cache class with no cast', () => {
        expect (method (typed, 'indexed')).toContain ('ccxt.pro.ArrayCache cache = ' + READ + ';');
        expect (method (typed, 'indexed')).not.toContain ('((ccxt.pro.ArrayCache)');
    });
    test ('a safeValue local declares the cache class with no cast', () => {
        expect (method (typed, 'viaSafe')).toContain ('ccxt.pro.ArrayCache cache = ' + READ + ';');
    });
    test ('a let local whose later writes are cache constructors is typed', () => {
        expect (method (typed, 'lazy')).toContain ('ccxt.pro.ArrayCache entry = ' + READ + ';');
        expect (method (typed, 'lazy')).toContain ('this.positionsByType[(string)key] = entry');
    });
    test ('a let local rebound to anything else stays boxed', () => {
        expect (method (typed, 'escaped')).not.toContain ('ccxt.pro.ArrayCache leaked');
    });
    test ('a literal key, an untyped key and a default argument keep the helper', () => {
        expect (method (typed, 'literalKey')).toContain ('this.safeValue(this.positionsByType, "swap")');
        expect (method (typed, 'untypedKey')).toContain ('this.safeValue(this.positionsByType, k)');
        expect (method (typed, 'withDefault')).toContain ('this.safeValue(this.positionsByType, key, 1)');
    });
    test ('a member declared a plain object dictionary keeps the helper', () => {
        expect (method (typed, 'otherMember')).toContain ('this.safeValue(this.plainByType, key)');
    });
    test ('an empty literal stored in the member names its declared value type', () => {
        expect (method (typed, 'reset')).toContain ('this.positionsByType = new Dictionary<string, ccxt.pro.ArrayCache>() {}');
        expect (method (typed, 'reset')).toContain ('this.plainByType = new Dictionary<string, object>() {}');
    });
    test ('with the member declared an object dictionary nothing changes', () => {
        expect (method (boxed, 'inline')).toContain ('this.safeValue(this.positionsByType, key)');
        expect (method (boxed, 'indexed')).toContain ('((ccxt.pro.ArrayCache)');
        expect (method (boxed, 'lazy')).not.toContain ('ccxt.pro.ArrayCache entry');
        expect (method (boxed, 'reset')).toContain ('this.positionsByType = new Dictionary<string, object>() {}');
    });
});

describe ('h99c03 an order book row stored inside its own Array.isArray test', () => {
    let root: string;
    let out: string;

    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h99c03b-'));
        const side = path.join (root, 'ts', 'src', 'base', 'ws', 'OrderBookSide.ts');
        const base = path.join (root, 'ts', 'src', 'base', 'Exchange.ts');
        const venue = path.join (root, 'ts', 'src', 'pro', 'b.ts');
        fs.mkdirSync (path.dirname (side), { recursive: true });
        fs.mkdirSync (path.dirname (venue), { recursive: true });
        fs.writeFileSync (side, 'export class OrderBookSide extends Array {\n    storeArray (delta: any[]): void { this.push (delta); }\n    store (price: any, size: any): void { this.push ([ price, size ]); }\n}\n');
        fs.writeFileSync (base, 'export class Exchange {\n    toArray (a: any): any[] { return a; }\n    use (x: any): any { return x; }\n}\n');
        fs.writeFileSync (venue,
            "import { Exchange } from '../base/Exchange';\n"
            + "import { OrderBookSide } from '../base/ws/OrderBookSide';\n"
            + 'export class B extends Exchange {\n'
            + '    side (): OrderBookSide { return new OrderBookSide (); }\n'
            + '    bound (bookside: any, rows: any[]) { for (let i = 0; i < rows.length; i++) { const row = rows[i]; if (Array.isArray (row)) { bookside.storeArray (row); } else { bookside.store (row, 1); } } }\n'
            + '    unguarded (bookside: any, loose: any) { bookside.storeArray (loose); }\n'
            + '    rebound (bookside: any, rows: any[]) { for (let i = 0; i < rows.length; i++) { let cell = rows[i]; if (Array.isArray (cell)) { cell = this.use (cell); bookside.storeArray (cell); } } }\n'
            + '    otherBranch (bookside: any, wrong: any) { if (Array.isArray (wrong)) { this.use (wrong); } else { bookside.storeArray (wrong); } }\n'
            + '}\n');
        const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
        t.setSharedProgram ([ venue ]);
        out = t.transpileCSharpByPath (venue).content;
        t.setSharedProgram ([]);
    });

    afterAll (() => {
        fs.rmSync (root, { recursive: true, force: true });
    });

    test ('the test binds the list and the store takes the binding', () => {
        expect (method (out, 'bound')).toContain ('(row is IList<object> rowAsList)');
        expect (method (out, 'bound')).toContain ('bookside.storeArray(rowAsList)');
        expect (method (out, 'bound')).not.toContain ('toArray');
    });
    test ('a store outside the test, on a rebound local or in the else branch binds nothing', () => {
        expect (method (out, 'unguarded')).not.toContain ('AsList');
        expect (method (out, 'rebound')).not.toContain ('AsList');
        expect (method (out, 'otherBranch')).not.toContain ('AsList');
    });
});
