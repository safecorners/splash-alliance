import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const PROJECT_ROOT = resolve(import.meta.dirname, '..');
const SCANNED_DIRECTORIES = ['src', 'tests', 'scripts', 'assets'];
const ROOT_CODE_FILES = [
  'index.html',
  'viewer.html',
  'vite.config.ts',
  'vitest.config.ts',
  'eslint.config.js',
  'tsconfig.json',
  'package.json',
];
const SCRIPT_EXTENSIONS = new Set(['.ts', '.js', '.mjs', '.cjs']);
const CODE_EXTENSIONS = new Set([...SCRIPT_EXTENSIONS, '.html', '.css', '.json']);

function collectFiles(directory: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const fullPath = join(directory, entry);
    if (statSync(fullPath).isDirectory()) {
      return collectFiles(fullPath);
    }
    return CODE_EXTENSIONS.has(extname(entry)) ? [fullPath] : [];
  });
}

function countScriptComments(source: string): number {
  const sourceFile = ts.createSourceFile('scan.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const commentStarts = new Set<number>();
  const recordRanges = (ranges: ts.CommentRange[] | undefined) => {
    for (const range of ranges ?? []) {
      commentStarts.add(range.pos);
    }
  };
  const visit = (node: ts.Node) => {
    recordRanges(ts.getLeadingCommentRanges(source, node.getFullStart()));
    recordRanges(ts.getTrailingCommentRanges(source, node.getEnd()));
    node.getChildren(sourceFile).forEach(visit);
  };
  visit(sourceFile);
  return commentStarts.size;
}

function stripCssStrings(source: string): string {
  return source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
}

function countFileComments(filePath: string): number {
  const source = readFileSync(filePath, 'utf8');
  const extension = extname(filePath);
  if (SCRIPT_EXTENSIONS.has(extension)) {
    return countScriptComments(source);
  }
  if (extension === '.html') {
    return (source.match(/<!--/g) ?? []).length;
  }
  if (extension === '.css') {
    return (stripCssStrings(source).match(/\/\*/g) ?? []).length;
  }
  JSON.parse(source);
  return 0;
}

function listProjectCodeFiles(): string[] {
  const rootFiles = ROOT_CODE_FILES.map((file) => join(PROJECT_ROOT, file)).filter((file) => {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  });
  const nestedFiles = SCANNED_DIRECTORIES.flatMap((directory) =>
    collectFiles(join(PROJECT_ROOT, directory)),
  );
  return [...rootFiles, ...nestedFiles];
}

describe('코드 주석 전면 금지 규칙', () => {
  it('스캐너가 한 줄·블록 주석을 감지하고 문자열 속 슬래시는 무시한다', () => {
    expect(countScriptComments('const url = "http://a/*b*/";')).toBe(0);
    expect(countScriptComments('const a = 1; // note')).toBe(1);
    expect(countScriptComments('/** doc */ const a = `x${1}//y`;')).toBe(1);
  });

  it('모든 코드·테스트·스크립트·설정 파일에 주석이 0건이다', () => {
    const files = listProjectCodeFiles();
    expect(files.length).toBeGreaterThan(0);
    const offenders = files
      .map((file) => ({ file: relative(PROJECT_ROOT, file), count: countFileComments(file) }))
      .filter((entry) => entry.count > 0);
    expect(offenders).toEqual([]);
  });
});
