import { describe, expect, it } from 'vitest'
import { fileExtension, resolveFileLanguage } from './file-language'

describe('resolveFileLanguage', () => {
  it.each([
    ['main.go', 'go'],
    ['src/server/Main.java', 'java'],
    ['src/lib.rs', 'rust'],
    ['src/app.ts', 'typescript'],
    ['src/App.tsx', 'typescript'],
    ['src/util.js', 'javascript'],
    ['src/Button.jsx', 'javascript'],
    ['scripts/tool.py', 'python'],
    ['config/settings.json', 'json'],
    ['config/app.yaml', 'yaml'],
    ['config/app.yml', 'yaml'],
    ['config/Cargo.toml', 'toml'],
    ['docs/README.md', 'markdown'],
    ['src/styles/main.css', 'css'],
    ['src/index.html', 'html'],
    ['scripts/run.sh', 'shell'],
    ['migrations/001.sql', 'sql'],
    ['src/Native.kt', 'kotlin'],
    ['src/View.swift', 'swift'],
    ['lib/task.rb', 'ruby'],
    ['public/index.php', 'php'],
    ['src/Program.cs', 'csharp'],
    ['src/core.c', 'c'],
    ['src/core.cpp', 'cpp'],
    ['src/core.hpp', 'cpp'],
    ['C:\\repo\\SRC\\MAIN.RS', 'rust']
  ])('resolves %s to %s', (path, expected) => {
    expect(resolveFileLanguage(path)).toBe(expected)
  })

  it('falls back to unknown for unknown or missing extensions', () => {
    expect(resolveFileLanguage('notes.xyzzy')).toBe('unknown')
    expect(resolveFileLanguage('LICENSE')).toBe('unknown')
    expect(resolveFileLanguage('')).toBe('unknown')
    expect(resolveFileLanguage(null)).toBe('unknown')
    expect(resolveFileLanguage(undefined)).toBe('unknown')
  })

  it('extracts normalised extensions and ignores query suffixes', () => {
    expect(fileExtension('/tmp/File.TSX?v=1')).toBe('tsx')
    expect(fileExtension('.env')).toBe('')
    expect(resolveFileLanguage('Dockerfile')).toBe('shell')
  })
})
