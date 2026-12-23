import path from 'node:path'
import shellQuote from 'shell-quote'
import childProcess from 'node:child_process'
import { createRequire } from 'node:module'

// Map from full process name to binary that starts the process
// We can't just re-use full process name, because it will spawn a new instance
// of the app every time
import COMMON_EDITORS_MACOS from './editor-info/macos.ts'
import COMMON_EDITORS_LINUX from './editor-info/linux.ts'
import COMMON_EDITORS_WIN from './editor-info/windows.ts'

function getEditorFromMacProcesses(output: string) {
  const processList = output.split('\n')
  for (const [processName, editor] of Object.entries(COMMON_EDITORS_MACOS)) {
    // Find editor by exact match.
    if (processList.includes(processName)) {
      return editor
    }
    const processNameWithoutApplications = processName.replace('/Applications', '')
    // Find editor installation not in /Applications.
    if (output.includes(processNameWithoutApplications)) {
      // Use the CLI command if one is specified
      if (processName !== editor) {
        return editor
      }
      // Use a partial match to find the running process path.  If one is found, use the
      // existing path since it can be running from anywhere.
      const runningProcess = processList.find((procName) =>
        procName.endsWith(processNameWithoutApplications),
      )
      if (runningProcess !== undefined) {
        return runningProcess
      }
    }
  }
  return undefined
}

const require = createRequire(import.meta.url)

function getWindowsProcessPaths(): string[] {
  try {
    return require('fast-process-list').getProcessPaths()
  } catch (ignoreError) {
    // The optional native addon may be unavailable or fail to enumerate processes.
  }

  return childProcess
    .execSync(
      'powershell -NoProfile -Command "' +
        '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' +
        'Get-CimInstance -Query \\"select executablepath from win32_process where executablepath is not null\\" | % { $_.ExecutablePath }' +
        '"',
      {
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    )
    .toString()
    .split('\r\n')
}

function getEditorFromWindowsProcesses(runningProcesses: string[]) {
  for (const runningProcess of runningProcesses) {
    const fullProcessPath = runningProcess.trim()
    const shortProcessName = path.win32.basename(fullProcessPath)

    if (COMMON_EDITORS_WIN.includes(shortProcessName)) {
      return fullProcessPath
    }
  }
  return undefined
}

function getEditorFromLinuxProcesses(output: string) {
  for (const [processName, editor] of Object.entries(COMMON_EDITORS_LINUX)) {
    if (output.includes(processName)) {
      return editor
    }
  }
  return undefined
}

function guessEditor(specifiedEditor?: string): [string | null, ...string[]] {
  if (specifiedEditor) {
    const [editor, ...args] = shellQuote.parse(specifiedEditor).map(String)
    return [editor ?? null, ...args]
  }

  if (process.env.LAUNCH_EDITOR) {
    return [process.env.LAUNCH_EDITOR]
  }

  if (process.versions.webcontainer) {
    return [process.env.EDITOR || 'code']
  }

  // We can find out which editor is currently running by:
  // `ps x` on macOS and Linux
  // `fast-process-list` or PowerShell on Windows
  try {
    if (process.platform === 'darwin') {
      const output = childProcess.execSync('ps x -o comm=', {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      const editor = getEditorFromMacProcesses(output)
      if (editor !== undefined) {
        return [editor]
      }
    } else if (process.platform === 'win32') {
      const editor = getEditorFromWindowsProcesses(getWindowsProcessPaths())
      if (editor !== undefined) {
        return [editor]
      }
    } else if (process.platform === 'linux') {
      // --no-heading No header line
      // x List all processes owned by you
      // -o comm Need only names column
      const output = childProcess.execSync('ps x --no-heading -o comm --sort=comm', {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      const editor = getEditorFromLinuxProcesses(output)
      if (editor !== undefined) {
        return [editor]
      }
    }
  } catch (ignoreError) {
    // Ignore...
  }

  // Last resort, use old skool env vars
  if (process.env.VISUAL) {
    return [process.env.VISUAL]
  } else if (process.env.EDITOR) {
    return [process.env.EDITOR]
  }

  return [null]
}

export default guessEditor
export { getEditorFromMacProcesses, getEditorFromWindowsProcesses, getEditorFromLinuxProcesses }
