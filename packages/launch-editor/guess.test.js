const assert = require('node:assert/strict')
const childProcess = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { describe, test } = require('node:test')

const guessEditor = require('./guess.js')
const { getEditorFromMacProcesses, getEditorFromWindowsProcesses, getEditorFromLinuxProcesses } =
  guessEditor

describe('getEditorFromMacProcesses', () => {
  test('maps an exact process path to its CLI command', () => {
    const output = [
      '/sbin/launchd',
      '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
      '/usr/sbin/cfprefsd',
    ].join('\n')
    assert.equal(getEditorFromMacProcesses(output), 'code')
  })

  test('uses the CLI command for an install outside /Applications', () => {
    // `Atom` maps to the short command `atom`, so even when running from a
    // custom location we should return that command.
    const output = ['/sbin/launchd', '/Users/me/dev/Atom.app/Contents/MacOS/Atom'].join('\n')
    assert.equal(getEditorFromMacProcesses(output), 'atom')
  })

  test('returns the running process path when the map points at itself', () => {
    // `CLion` maps to its own full path, so for an install outside
    // /Applications we should return the actual running path.
    const runningPath = '/Users/me/dev/CLion.app/Contents/MacOS/clion'
    const output = ['/sbin/launchd', runningPath].join('\n')
    assert.equal(getEditorFromMacProcesses(output), runningPath)
  })

  test('returns undefined when no editor is running', () => {
    const output = ['/sbin/launchd', '/usr/sbin/cfprefsd'].join('\n')
    assert.equal(getEditorFromMacProcesses(output), undefined)
  })
})

describe('getEditorFromWindowsProcesses', () => {
  test('returns the full executable path of a known editor', () => {
    const codePath = 'C:\\Program Files\\Microsoft VS Code\\Code.exe'
    const output = ['C:\\Windows\\System32\\svchost.exe', codePath].join('\r\n')
    assert.equal(getEditorFromWindowsProcesses(output), codePath)
  })

  test('returns undefined when no editor is running', () => {
    const output = ['C:\\Windows\\System32\\svchost.exe', 'C:\\Windows\\explorer.exe'].join('\r\n')
    assert.equal(getEditorFromWindowsProcesses(output), undefined)
  })
})

describe('getEditorFromLinuxProcesses', () => {
  test('maps a process name to its CLI command', () => {
    const output = ['systemd', 'code', 'bash'].join('\n')
    assert.equal(getEditorFromLinuxProcesses(output), 'code')
  })

  test('maps sublime_text to subl', () => {
    const output = ['systemd', 'sublime_text'].join('\n')
    assert.equal(getEditorFromLinuxProcesses(output), 'subl')
  })

  test('matches code-insiders', () => {
    const output = ['systemd', 'code-insiders'].join('\n')
    assert.equal(getEditorFromLinuxProcesses(output), 'code-insiders')
  })

  test('matches whole process names instead of substrings', () => {
    const output = ['systemd', 'cursor', 'vscode-server'].join('\n')
    assert.equal(getEditorFromLinuxProcesses(output), 'cursor')
  })

  test('does not match code inside another process name', () => {
    const output = ['systemd', 'vscode-server'].join('\n')
    assert.equal(getEditorFromLinuxProcesses(output), undefined)
  })

  test('returns undefined when no editor is running', () => {
    const output = ['systemd', 'bash', 'sshd'].join('\n')
    assert.equal(getEditorFromLinuxProcesses(output), undefined)
  })
})

describe('guessEditor on Linux', () => {
  function mockLinuxEnv(t, env) {
    t.mock.property(process, 'platform', 'linux')
    const originalEnv = {}
    for (const [key, value] of Object.entries(env)) {
      originalEnv[key] = process.env[key]
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
    t.after(() => {
      for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) {
          delete process.env[key]
        } else {
          process.env[key] = value
        }
      }
    })
  }

  test('prefers the remote CLI beside VSCODE_GIT_ASKPASS_NODE', (t) => {
    const askpassNode = path.join('/home/user/.cursor-server/bin/abc123', 'node')
    const remoteCli = path.join(path.dirname(askpassNode), 'bin', 'remote-cli', 'cursor')
    mockLinuxEnv(t, {
      LAUNCH_EDITOR: undefined,
      VSCODE_GIT_ASKPASS_NODE: askpassNode,
    })
    t.mock.method(fs, 'existsSync', (file) => file === remoteCli)
    const execSync = t.mock.method(childProcess, 'execSync', () =>
      Buffer.from(['systemd', 'code'].join('\n')),
    )

    assert.deepEqual(guessEditor(), [remoteCli])
    assert.equal(execSync.mock.callCount(), 0)
  })

  test('falls back to process detection when remote CLI is absent', (t) => {
    const askpassNode = path.join('/home/user/.vscode-server/bin/abc123', 'node')
    mockLinuxEnv(t, {
      LAUNCH_EDITOR: undefined,
      VSCODE_GIT_ASKPASS_NODE: askpassNode,
    })
    t.mock.method(fs, 'existsSync', () => false)
    t.mock.method(childProcess, 'execSync', () => Buffer.from(['systemd', 'code'].join('\n')))

    assert.deepEqual(guessEditor(), ['code'])
  })
})
