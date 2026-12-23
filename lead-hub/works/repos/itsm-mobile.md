---
name: itsm-mobile
title: ServiceOps mobile app
match: ^itsm-mobile
stack: Flutter (Dart 3), provider, GetIt, Dio, Socket.IO and STOMP clients, Firebase push, json_serializable
---
## Commands
unit test: flutter test (only a stub test/widget_test.dart exists; it proves nothing)
lint: flutter analyze
run locally: flutter run --flavor prod -t lib/main.dart (the launch setup in .vscode/launch.json; needs the Flutter SDK, a device or emulator, the secrets.json asset, and a reachable ServiceOps server)
## Never
- Never hand-edit *.g.dart or lib/generated/; regenerate with dart run build_runner build.
- Never use print; use debugPrint.
- Never checkout, switch, pull, stash or reset in the web or server reference clones; read origin/master through the git ref.
- Never add or edit docs/graph.json, docs/codemap.md, CLAUDE.md or any .md file inside a fix.
- Never say behaviour was seen working; the app is not run, only analysed.
## Principles
### read-the-maps-before-the-code
when: you start a task and need to find where something lives
stages: understand
check: the worker names the files from CLAUDE.md, docs/codemap.md or docs/graph.json before any wide grep
from: CLAUDE.md, .claude/skills/bugfix/SKILL.md
Read in this order: CLAUDE.md, docs/codemap.md, docs/graph.json. Stop when you can name the files.
Grep or open source only when those three do not answer.
Trace the real flow: screen or widget, then provider or viewmodel, then service, then ApiClient.

### name-the-repo-in-every-graph-call
when: you run GitNexus impact, context, query or detect_changes
stages: understand, fix, review
check: every call has repo itsm-mobile, and impact was run on each changed symbol with a judgement written down
from: .claude/skills/bugfix/SKILL.md, AGENTS.md
Two repos share the index, so a call without --repo itsm-mobile fails.
Refresh first with node .gitnexus/run.cjs analyze --no-stats; without --no-stats it dirties CLAUDE.md and AGENTS.md.
The graph does not see getIt.get<T>(), context.read<T>(), Consumer<T> or FlotoRouter route names; use docs/graph.json for those.
A popular helper scores CRITICAL only for being popular; say why the risk is real or not.

### check-web-and-server-master-first
when: you must decide what the correct behaviour is
stages: understand, reproduce
check: the report gives the web and server master commit it read, or one line saying there is no web counterpart
from: .claude/skills/bugfix/SKILL.md, .claude/skills/build-feature/references/reference-repos.md
Read the web client and the server on origin/master before deciding what is correct.
Fetch origin master, then read with git show and git grep on the ref, never the checked-out files.
Read field names and enum values from the server code, not from the web client or from a guess.
A fix needed in web or server is reported, not made there.

### extend-the-existing-service-and-provider
when: the change needs a new API call, new state, a new screen or a new widget
stages: understand, fix, review
check: no second service or provider for a domain that already has one; new ones are registered in lib/main.dart and lib/providers/all_providers.dart
from: CLAUDE.md, .claude/skills/bugfix/SKILL.md
Add to the module's existing lib/services/*_service.dart and provider. A parallel one is a defect.
Services get ApiClient through getIt.get<ApiClient>() and are registered in lib/main.dart.
Providers go in all_providers.dart: flotomateProviders (global) or authenticatedUserProviders (logged in). The wrong list leaks state across logout and tenant switch.
For widgets, check .claude/skills/build-feature/references/shared-components.md first; a new file in lib/widgets/ is the last resort.

### no-inline-user-text
when: the change adds or changes text the user sees
stages: fix, review
check: every new string is a key in lib/constants/keys.dart with entries under i18n/, read through translation(key: Keys.xyz)
from: CLAUDE.md
All user-facing strings are keys in lib/constants/keys.dart plus the ARB files in i18n/.
Read them with translation(...) or translationPlural(...) from lib/helpers/helper_function.dart.
Reuse an existing key before adding a new one.

### colours-and-page-ground-from-the-theme
when: the change touches a screen
stages: fix, prove, review
check: .claude/skills/build-feature/scripts/theme_audit.sh was run on each changed screen file and its output is in the report
from: .claude/skills/bugfix/SKILL.md
Every colour comes from context.*, AppTheme.*Style or an isDarkMode-aware helper. A section body is never a Card.
Page.Page centres its child; wrap short content in Container(alignment: Alignment.topCenter, ...).
A screen of ServiceOpsCard needs Page.Page(backgroundColor: context.surface); a page of custom.ExpansionTile sections leaves it unset.
Nothing else catches these, and both themes ship.

### ask-before-touching-the-auth-seams
when: the plan touches auth, tokens, MFA, ApiClient interceptors, secure storage or the root-device check
stages: understand, fix
check: the report lists which stop trigger fired and what the lead answered, or says none fired
from: .claude/skills/bugfix/SKILL.md
Confirm with the lead before changing lib/services/auth_service.dart, lib/services/fstorage.dart, ApiClient interceptors, or the root-device check in main().
The same applies to anything with three or more dependents.
Routine contained changes need no permission.

### the-diff-is-code-only
when: you finish a fix and prepare the change
stages: fix, prove, review
check: git status --short lists only lib/, i18n/, test/ and platform folders
from: .claude/skills/bugfix/SKILL.md, CLAUDE.md
Do not run scripts/build_graph.py or regenerate docs/ in a fix.
If you added, renamed, moved or deleted a .dart file or a top-level class, say in the report that the map is stale.
A second bug found on the way is a follow-up in the report, not part of this change.
Remove only the imports and variables your own change made unused.

### say-what-was-not-proven
when: you report how the change was verified
stages: prove, review
check: the report shows the real flutter analyze output, names exactly which tests ran, and has a manual QA checklist for this change
from: .claude/skills/bugfix/SKILL.md
flutter analyze is the main check; fix what your change introduced and say which noise was already there.
The repo has one stub test, so "tests pass" is not evidence. Add a focused test when the fix has a pure testable core.
State plainly that behaviour was not executed, and list empty, error, offline, no-permission, dark-mode and short-content states for manual QA.
