import childProcess from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import guessEditor, {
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
    expect(getEditorFromMacProcesses(output)).toBe('code')
  })

  test('uses the CLI command for an install outside /Applications', () => {
    // `Atom` maps to the short command `atom`, so even when running from a
    // custom location we should return that command.
    const output = ['/sbin/launchd', '/Users/me/dev/Atom.app/Contents/MacOS/Atom'].join('\n')
    expect(getEditorFromMacProcesses(output)).toBe('atom')
  })

  test('returns the running process path when the map points at itself', () => {
    // `CLion` maps to its own full path, so for an install outside
    // /Applications we should return the actual running path.
    const runningPath = '/Users/me/dev/CLion.app/Contents/MacOS/clion'
    const output = ['/sbin/launchd', runningPath].join('\n')
    expect(getEditorFromMacProcesses(output)).toBe(runningPath)
  })

  test('returns undefined when no editor is running', () => {
    const output = ['/sbin/launchd', '/usr/sbin/cfprefsd'].join('\n')
    expect(getEditorFromMacProcesses(output)).toBeUndefined()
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

  test('matches code-insiders', () => {
    const output = ['systemd', 'code-insiders'].join('\n')
    expect(getEditorFromLinuxProcesses(output)).toBe('code-insiders')
  })

  test('matches whole process names', () => {
    expect(getEditorFromLinuxProcesses('systemd\n  cursor\nvscode-server')).toBe('cursor')
    expect(getEditorFromLinuxProcesses('systemd\nvscode-server')).toBeUndefined()
  })

  test('returns undefined when no editor is running', () => {
    const output = ['systemd', 'bash', 'sshd'].join('\n')
    expect(getEditorFromLinuxProcesses(output)).toBeUndefined()
  })
})

describe('guessEditor on Linux', () => {
  const server = path.resolve('cursor-server')
  const cli = path.join(server, 'bin', 'remote-cli', 'cursor')

  beforeEach(() => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }))
    vi.stubEnv('LAUNCH_EDITOR', undefined)
    vi.stubEnv('VSCODE_GIT_ASKPASS_NODE', path.join(server, 'node'))
    vi.spyOn(childProcess, 'execSync').mockReturnValue('systemd\ncode')
    vi.spyOn(fs, 'existsSync').mockImplementation((file) => file === cli)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  test('prefers the session CLI over a running editor', () => {
    expect(guessEditor()).toEqual([cli])
    expect(childProcess.execSync).not.toHaveBeenCalled()
  })

  test('falls back to process detection when the remote CLI is missing', () => {
    vi.mocked(fs.existsSync).mockReturnValue(false)
    expect(guessEditor()).toEqual(['code'])
  })

  test('ignores relative askpass paths', () => {
    vi.stubEnv('VSCODE_GIT_ASKPASS_NODE', 'node')
    expect(guessEditor()).toEqual(['code'])
    expect(fs.existsSync).not.toHaveBeenCalled()
  })

  test('respects explicit editor settings before looking for a remote CLI', () => {
    vi.stubEnv('LAUNCH_EDITOR', 'vim')
    expect(guessEditor()).toEqual(['vim'])
    expect(guessEditor('emacs')).toEqual(['emacs'])
    expect(fs.existsSync).not.toHaveBeenCalled()
  })
})
