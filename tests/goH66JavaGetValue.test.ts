import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('Go H66 GetListFromArrayIndex and JSON-doc typeof string', () => {
    const printFile = (rel: string, files: Record<string, string>): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h66-go-'));
        try {
            const srcRoot = path.join (tmp, 'ts', 'src');
            for (const [ file, body ] of Object.entries (files)) {
                const full = path.join (srcRoot, file);
                fs.mkdirSync (path.dirname (full), { 'recursive': true });
                fs.writeFileSync (full, body);
            }
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (srcRoot, rel)).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };

    test ('getListFromArrayIndex lowers base return and caller local to []any', () => {
        const out = printFile ('base/Exchange.ts', {
            'base/Exchange.ts': `
                type List = any[];
                type int = number;
                export class Exchange {
                    toArray (a: any): any[] { return []; }
                    safeString (o: any, k: any, d?: string): string { return d ?? ''; }
                    getListFromArrayIndex (rows: List, index: int): string[] {
                        const newArray = this.toArray (rows);
                        const results: string[] = [];
                        for (let i = 0; i < newArray.length; i++) {
                            results.push (this.safeString (newArray[i], index, ''));
                        }
                        return results;
                    }
                    user (rows: List) {
                        const symbols = this.getListFromArrayIndex (rows, 0);
                        return symbols;
                    }
                }
            `,
        });
        expect (out).toContain ('GetListFromArrayIndex(rows any, index any) []any {');
        expect (out).toContain ('var symbols []any = this.GetListFromArrayIndex(rows, 0)');
    });

    test ('recursive paramsToString with typeof value === string on json-doc map emits native type assertion', () => {
        const out = printFile ('cryptocom.ts', {
            'base/Exchange.ts': `
                export class Exchange {
                    extend (...args: any[]): any { return {}; }
                    safeValue (o: any, k: any, d?: any): any { return d; }
                    safeString (o: any, k: any, d?: string): string { return d ?? ''; }
                    json (o: any): string { return ''; }
                }
            `,
            'cryptocom.ts': `
                import { Exchange } from './base/Exchange';
                type Dict = Record<string, any>;
                type int = number;
                export class cryptocom extends Exchange {
                    paramsToString (obj: any, depth: int): string {
                        const objectDict: Dict = this.extend ({}, obj);
                        const keys = Object.keys (objectDict);
                        let returnString = '';
                        for (let i = 0; i < keys.length; i++) {
                            const key: string = keys[i];
                            const value = this.safeValue (objectDict, key);
                            if (Array.isArray (value)) {
                                for (let j = 0; j < value.length; j++) {
                                    returnString += this.paramsToString (value[j], depth + 1);
                                }
                            } else if (typeof value === 'string') {
                                const valueString: string = this.safeString (objectDict, key, '');
                                if (valueString === 'undefined') {
                                    returnString += 'null';
                                } else {
                                    returnString += valueString;
                                }
                            } else {
                                returnString += this.json (value);
                            }
                        }
                        return returnString;
                    }
                    sign (params: Dict = {}): string {
                        const requestParams = this.extend ({}, params);
                        return this.paramsToString (requestParams, 0);
                    }
                }
            `,
        });
        expect (out).not.toContain ('IsString(');
        expect (out).not.toContain ('IsEqual(');
        expect (out).toContain ('} else if _, isStr := value.(string); isStr {');
    });
});
