import { describe, expect, test } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  getEditorFromMacProcesses,
  getEditorFromWindowsProcesses,
  getEditorFromLinuxProcesses,
} from './guess.ts'

describe('getEditorFromMacProcesses', () => {
  test('maps an exact process path to its CLI command', () => {
    const output = [
      '/sbin/launchd',
      '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
      '/usr/sbin/cfprefsd',
    ].join('\n')
    expect(getEditorFromMacProcesses(output, () => true)).toBe('code')
  })

  test('uses the CLI command for an install outside /Applications', () => {
    // `Atom` maps to the short command `atom`, so even when running from a
    // custom location we should return that command.
    const output = ['/sbin/launchd', '/Users/me/dev/Atom.app/Contents/MacOS/Atom'].join('\n')
    expect(getEditorFromMacProcesses(output, () => true)).toBe('atom')
  })

  test('returns the running process path when the map points at itself', () => {
    // `CLion` maps to its own full path, so for an install outside
    // /Applications we should return the actual running path.
    const runningPath = '/Users/me/dev/CLion.app/Contents/MacOS/clion'
    const output = ['/sbin/launchd', runningPath].join('\n')
    expect(getEditorFromMacProcesses(output, () => true)).toBe(runningPath)
  })

  test('returns undefined when no editor is running', () => {
    const output = ['/sbin/launchd', '/usr/sbin/cfprefsd'].join('\n')
    expect(getEditorFromMacProcesses(output)).toBeUndefined()
  })

  test('finds an available custom installation after a stale process', () => {
    const standard = '/Applications/CLion.app/Contents/MacOS/clion'
    const stale = '/old/CLion.app/Contents/MacOS/clion'
    const usable = '/new/CLion.app/Contents/MacOS/clion'
    expect(
      getEditorFromMacProcesses([standard, stale, usable].join('\n'), (p) => p === usable),
    ).toBe(usable)
  })

  test('falls back to an available code CLI when a running editor CLI is missing', () => {
    const visual = process.env.VISUAL
    const editor = process.env.EDITOR
    try {
      delete process.env.VISUAL
      delete process.env.EDITOR
      const cursor = '/Applications/Cursor.app/Contents/MacOS/Cursor'
      const available = (command: string) => command === 'code'
      expect(getEditorFromMacProcesses(cursor, available)).toBe('code')
      expect(getEditorFromMacProcesses('/sbin/launchd', available)).toBeUndefined()
      process.env.VISUAL = 'vim'
      expect(getEditorFromMacProcesses(cursor, available)).toBeUndefined()
    } finally {
      if (visual === undefined) delete process.env.VISUAL
      else process.env.VISUAL = visual
      if (editor === undefined) delete process.env.EDITOR
      else process.env.EDITOR = editor
    }
  })

  test.skipIf(process.platform === 'win32')('resolves PATH entries through symlinks', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-editor-path-'))
    const oldPath = process.env.PATH
    try {
      fs.mkdirSync(path.join(dir, 'actual', 'inner'), { recursive: true })
      fs.symlinkSync(path.join(dir, 'actual', 'inner'), path.join(dir, 'link'))
      fs.writeFileSync(path.join(dir, 'cursor'), '', { mode: 0o755 })
      fs.writeFileSync(path.join(dir, 'actual', 'zed'), '', { mode: 0o755 })
      process.env.PATH = `${dir}/link/..`
      const cursor = '/Applications/Cursor.app/Contents/MacOS/Cursor'
      const zed = '/Applications/Zed.app/Contents/MacOS/zed'
      expect(getEditorFromMacProcesses([cursor, zed].join('\n'))).toBe('zed')
    } finally {
      if (oldPath === undefined) delete process.env.PATH
      else process.env.PATH = oldPath
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test.skipIf(process.platform === 'win32')('skips unavailable CLI commands', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-editor-'))
    const oldPath = process.env.PATH
    try {
      fs.writeFileSync(path.join(dir, 'cursor'), '', { mode: 0o644 })
      fs.writeFileSync(path.join(dir, 'zed'), '', { mode: 0o755 })
      process.env.PATH = dir
      const cursor = '/Applications/Cursor.app/Contents/MacOS/Cursor'
      const zed = '/Applications/Zed.app/Contents/MacOS/zed'
      expect(getEditorFromMacProcesses(cursor)).toBeUndefined()
      expect(getEditorFromMacProcesses([cursor, zed].join('\n'))).toBe('zed')
      fs.unlinkSync(path.join(dir, 'cursor'))
      expect(getEditorFromMacProcesses([cursor, zed].join('\n'))).toBe('zed')
    } finally {
      if (oldPath === undefined) delete process.env.PATH
      else process.env.PATH = oldPath
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('getEditorFromWindowsProcesses', () => {
  test('returns the full executable path of a known editor', () => {
    const codePath = 'C:\\Program Files\\Microsoft VS Code\\Code.exe'
    const output = ['C:\\Windows\\System32\\svchost.exe', codePath].join('\r\n')
    expect(getEditorFromWindowsProcesses(output)).toBe(codePath)
  })

  test('returns undefined when no editor is running', () => {
    const output = ['C:\\Windows\\System32\\svchost.exe', 'C:\\Windows\\explorer.exe'].join('\r\n')
    expect(getEditorFromWindowsProcesses(output)).toBeUndefined()
  })
})

describe('getEditorFromLinuxProcesses', () => {
  test('maps a process name to its CLI command', () => {
    const output = ['systemd', 'code', 'bash'].join('\n')
    expect(getEditorFromLinuxProcesses(output)).toBe('code')
  })

  test('maps sublime_text to subl', () => {
    const output = ['systemd', 'sublime_text'].join('\n')
    expect(getEditorFromLinuxProcesses(output)).toBe('subl')
  })

  test('matches code-insiders before code due to key order', () => {
    const output = ['systemd', 'code-insiders'].join('\n')
    expect(getEditorFromLinuxProcesses(output)).toBe('code-insiders')
  })

  test('returns undefined when no editor is running', () => {
    const output = ['systemd', 'bash', 'sshd'].join('\n')
    expect(getEditorFromLinuxProcesses(output)).toBeUndefined()
  })
})
