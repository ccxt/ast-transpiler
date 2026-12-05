import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `e instanceof X` on a catch variable tests the clause's typed *Error local against the XFamily set
describe ('h59g08: instanceof on a catch variable prints a typed family test', () => {
    const HEAD = 'class BaseExchange {\n    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const ERRORS = 'class OrderNotFound extends Error {}\nclass AuthenticationError extends Error {}\n';
    const print = (body: string, rel: string[] = [ 'x.ts' ]): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h59g08-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', ...rel);
            fs.mkdirSync (path.dirname (file), { 'recursive': true });
            const up = rel.map (() => '..').slice (1).concat ([ 'base', 'Exchange.js' ]).join ('/');
            fs.writeFileSync (file, 'import Exchange from \'./' + up + '\';\n' + ERRORS + 'export default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const TRY = (test: string, name = 'e') => '    f (a: any) {\n        try {\n            this.keep (a);\n        } catch (' + name + ') {\n' + test + '        }\n    }\n';
    test ('an if test reads the typed local declared once at the top of the catch body', () => {
        const out = print (TRY ('            if (e instanceof OrderNotFound) {\n                throw e;\n            }\n'));
        expect (out).toContain ('// catch block:\n');
        expect (out).toMatch (/\/\/ catch block:\n\s*eErr, _ := e\.\(\*Error\)\n\s*if eErr != nil && OrderNotFoundFamily\[eErr\.Type\] \{/);
        expect (out).not.toContain ('IsInstance(');
    });
    test ('a negated test and a two-test condition share the one local', () => {
        const out = print (TRY ('            if (!(error instanceof OrderNotFound)) {\n                throw error;\n            }\n            if ((error instanceof OrderNotFound) || (error instanceof AuthenticationError)) {\n                this.keep (a);\n            }\n', 'error'));
        expect (out.split ('errorErr, _ := error.(*Error)').length).toBe (2);
        expect (out).toContain ('if !(errorErr != nil && OrderNotFoundFamily[errorErr.Type]) {');
        expect (out).toContain ('if (errorErr != nil && OrderNotFoundFamily[errorErr.Type]) || (errorErr != nil && AuthenticationErrorFamily[errorErr.Type]) {');
        expect (out).not.toContain ('IsInstance(');
    });
    test ('an else-if test deep in the catch body is typed', () => {
        const out = print (TRY ('            if (a !== undefined) {\n                this.keep (a);\n            } else if (e instanceof AuthenticationError) {\n                this.keep (e);\n            }\n'));
        expect (out).toContain ('} else if eErr != nil && AuthenticationErrorFamily[eErr.Type] {');
        expect (out.split ('eErr, _ := e.(*Error)').length).toBe (2);
    });
    test ('negative: a catch without a type test declares no local', () => {
        const out = print (TRY ('            this.keep (e);\n'));
        expect (out).not.toContain ('eErr');
    });
    test ('negative: a value that is not the catch variable keeps the helper', () => {
        const out = print (TRY ('            if (a instanceof OrderNotFound) {\n                throw e;\n            }\n'));
        expect (out).toContain ('IsInstance(a, OrderNotFound)');
        expect (out).not.toContain ('eErr');
    });
    test ('negative: a test outside any catch keeps the helper', () => {
        const out = print ('    f (e: any) {\n        if (e instanceof OrderNotFound) {\n            this.keep (e);\n        }\n    }\n');
        expect (out).toContain ('IsInstance(e, OrderNotFound)');
        expect (out).not.toContain ('eErr');
    });
    test ('negative: a member right-hand side keeps the helper', () => {
        const out = print ('    Kind: any = undefined;\n' + TRY ('            if (e instanceof this.Kind) {\n                throw e;\n            }\n'));
        expect (out).toContain ('IsInstance(e, ');
        expect (out).not.toContain ('eErr');
    });
    test ('test sources emit ccxt-qualified typed error family tests without IsInstance', () => {
        const body = TRY ('            if (e instanceof OrderNotFound) {\n                throw e;\n            }\n');
        for (const rel of [ [ 'test', 'x.ts' ], [ 'pro', 'test', 'x.ts' ] ]) {
            const out = print (body, rel);
            expect (out).toMatch (/\/\/ catch block:\n\s*eErr, _ := e\.\(\*ccxt\.Error\)\n\s*if eErr != nil && ccxt\.OrderNotFoundFamily\[eErr\.Type\] \{/);
            expect (out).not.toContain ('IsInstance(');
        }
    });
});
