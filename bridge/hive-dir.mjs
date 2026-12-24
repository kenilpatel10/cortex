// Where the Hivemind app keeps its sessions and its terminal connection: a different folder on macOS than on Linux.
import os from 'node:os'
import path from 'node:path'

export const HIVE_DIR = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'hivemind') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'hivemind')
