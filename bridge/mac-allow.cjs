// How to let Cortex read and work other apps, in the words of the macOS this computer has. From 27.3 on, the switch under Accessibility is gone for ordinary apps:
// they are added on a page of their own, System & App Protection Override (the Accessibility page that is left takes only real accessibility apps).
// Used by the service and by the desktop app, so both say the same.
const { readFileSync } = require('node:fs')
const version = () => { try { return /ProductVersion<\/key>\s*<string>([\d.]+)/.exec(readFileSync('/System/Library/CoreServices/SystemVersion.plist', 'utf8'))?.[1] || '' } catch { return '' } }
const allowHow = (v = version()) => { const [a = 0, b = 0] = v.split('.').map(Number); return a > 27 || (a === 27 && b >= 3) ? 'under System & App Protection Override press +, choose Cortex, then Override System Protections' : 'switch Cortex on under Accessibility' }
module.exports = { allowHow }
