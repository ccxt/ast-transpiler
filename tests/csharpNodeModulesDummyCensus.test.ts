import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

const config = {
    'verbose': false,
    'csharp': {
        'parser': { 'NUM_LINES_END_FILE': 0 },
    },
};

describe('C# census keeps in-memory __dummy-file.ts under node_modules', () => {
    test('boolean parameter census still runs when __dummy-file.ts sits under node_modules', () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ast-cs-nm-'));
        try {
            const dummyDir = path.join(tmpRoot, 'node_modules', 'ast-transpiler', 'dist');
            fs.mkdirSync(dummyDir, { recursive: true });
            const dummyPath = path.join(dummyDir, '__dummy-file.ts');
            const ts = `
class testMainClass {
    testMethod (flag: boolean = false) {
        if (flag) {
            return 1;
        }
        return 0;
    }
    run () {
        return this.testMethod (true);
    }
}
`;
            fs.writeFileSync(dummyPath, ts, 'utf8');
            const transpiler = new Transpiler(config);
            const out = transpiler.transpileCSharpByPath(dummyPath).content;
            expect(out).toContain('bool? flag = null');
            expect(out).toContain('if (flag == true)');
            expect(out).not.toContain('isTrue(');
            const otherPath = path.join(dummyDir, 'other.ts');
            fs.writeFileSync(otherPath, ts, 'utf8');
            const otherOut = transpiler.transpileCSharpByPath(otherPath).content;
            expect(otherOut).toContain('object flag = null');
            expect(otherOut).toContain('isTrue(flag)');
        } finally {
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });
});
