import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe('h131-c03: C# dynamic throw emits native Activator.CreateInstance without throwDynamicException', () => {
    test('element-access and variable-type throws use Activator.CreateInstance while known classes stay direct new', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h131c03-'));
        try {
            const file = path.join(dir, 'ts', 'src', 'base', 'Exchange.ts');
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, [
                'class ExchangeError extends Error {}',
                'class Exchange {',
                '    throwFromMap (exact: any, key: string, message: string) {',
                '        throw new exact[key] (message);',
                '    }',
                '    throwFromVar (errClass: any, message: string) {',
                '        throw new errClass (message);',
                '    }',
                '    throwKnown (message: string) {',
                '        throw new ExchangeError (message);',
                '    }',
                '}',
            ].join('\n') + '\n');
            const config = { verbose: false, csharp: { parser: { NUM_LINES_END_FILE: 0 } } };
            const out = new Transpiler(config as any).transpileCSharpByPath(file).content;
            expect(out).not.toContain('throwDynamicException');
            expect(out).toContain('throw (Exception)Activator.CreateInstance((Type)');
            expect(out).toContain('throw (Exception)Activator.CreateInstance((Type)errClass, (string)message);');
            expect(out).not.toContain('return null;');
            expect(out).toContain('throw new ExchangeError ((string)message) ;');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
