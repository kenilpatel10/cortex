---
name: motadata-itsm-frontend-vue3
title: ServiceOps frontend (Vue 3)
match: ^motadata-itsm-frontend-vue3
stack: Vue 3 (script setup), Pinia, Vue Router 4, Ant Design Vue 4 behind the Motadata UI library (M* components, symlinked at ui/), Vite, Tailwind, Vitest + jsdom, Playwright, ESLint + Prettier + Semgrep
---
## Commands
unit test: one file `npx vitest run <path>/__tests__/<name>.test.js --reporter=verbose`; all `npm run test` (vitest run)
lint: `npm run lint` (eslint src/); staged-files check without changes `npm run precheck` (ESLint + Prettier + Semgrep)
run locally: `npm run dev` (Vite on http://localhost:3001). Needs Node from .nvmrc, the sibling repo ../motadata-ui-vue3 (symlinked as ui/), and .env.local with VITE_BASE_URL because the dev server proxies API calls to that backend
e2e: `npx playwright test --project=task e2e/task/<task-id>.spec.js` for one task spec; all `npm run test:e2e`. Target is E2E_BASE_URL from .env.e2e. With no E2E_BASE_URL it uses http://localhost:3001 and starts `npm run dev` itself. In this checkout .env.e2e sets E2E_BASE_URL to a remote QA server, so by default e2e runs against that remote server, not localhost
## Never
- Never run e2e or reproduce a bug against the remote QA server that .env.e2e points at (it is a shared server with a real login) unless the lead says so; use the local dev server instead.
- Never print, copy or commit values from .env.local, .env.e2e or e2e/.auth/user.json.
- Never import a `Floto*`, `M*`, `a-*` or `AdminPage` component; they are global. Never use `a-` tags directly, use the `M` component.
- Never use `v-html` with user input and never hardcode a secret; one such finding is always REQUEST CHANGES in review.
- Never change a shared base component (`src/components/_base-*.vue`, `Floto*` globals, the ui/ library) for a single-module bug without confirming with the lead first.
- Never recreate vitest.config.js, src/tests/setup.js or the helpers in src/tests/helpers/; they are already set up.
## Principles
### global-components-no-import
when: You add or touch a component tag or an import in a .vue file
stages: fix, review
check: The diff has no import line for Floto*, M*, a-* or AdminPage, and every local import ends in `.vue`
from: CLAUDE.md
`Floto*` (from src/components/_base-*.vue), `M*` (ui library) and `AdminPage` are registered globally. Use them in the template with no import.
Do not write `a-` tags; use the M-prefix component instead (`MIcon` not `a-icon`).
Only local module components are imported, and the path must end in `.vue`. A missing `.vue` breaks the build and the Semgrep hook.

### v-model-per-component
when: You bind a value, open state or checked state on an M* or Floto* component
stages: fix, prove, review
check: Each binding in the diff matches the table in CLAUDE.md / review-pr component-rules.md
from: CLAUDE.md
The binding differs per component. `MInput`: `v-model`. `MSelect`, `MRadioGroup`: `v-model:value`. `MTab`: `v-model:activeKey`.
`MCheckbox`, `MSwitch`: `:checked` plus `@change`, never `v-model`. `MModal`, `MDrawer`, `FlotoDrawer`: `:open`, never `:visible`. `MCol`: `:size` (1-12), not `:span`.
`SortableList` and `FlotoModuleTabs` take `:model-value`, not `:value`.
Never put `v-model:open` and `@update:open` on the same element; use `:open` plus `@update:open`.
When `FlotoFormItem` wraps a custom child, put `v-model` on both, on the same ref; with only the child bound, validation breaks.

### store-through-helpers
when: A component needs store state or a store action
stages: understand, fix, review
check: No `storeToRefs` and no `useXxxStore` import in any .vue file in the diff; only `useXxxComputed` / `useXxxMethods`
from: CLAUDE.md
Components read state with `useXxxComputed()` and call actions with `useXxxMethods()` from `@/state/<name>/helpers`.
`storeToRefs()` is allowed only inside `helpers.js`. Each store folder is three files: `<name>Store.js`, `helpers.js`, `api.js`.
Look in `src/state/*/helpers.js` for an existing helper before writing a new one. No Vuex imports (`@state/modules/...`).

### i18n-custom-composable
when: You add or change any text shown to the user
stages: fix, review
check: `useI18n` is imported from `@/composables/useI18n`; no `$t(`, `$tc(`, `window.$t(` or `from 'vue-i18n'` in the diff
from: .claude/skills/review-pr/SKILL.md
Import `useI18n` from `@/composables/useI18n`, never from `vue-i18n`. Use `t` / `tc` for root keys and `__t` / `__tc` for keys of the current module.
Do not join translations with `+`. In API files use `getRootTranslator()` from `@utils/get-module-translator`.
A child module `main.vue` that uses `__t()` must call `setCurrentModule()`.

### page-wrapper-by-type
when: You build or fix the layout of a list, detail, form or wizard page
stages: understand, fix, review
check: List pages use `AdminPage :remove-scroll="true"`; detail and form pages use `FlotoFixedView` + `FlotoPageHeader`; no `FlotoFixedView` inside `AdminPage`
from: CLAUDE.md
List page: `AdminPage :remove-scroll="true"` with `FlotoCrudContainer as-table`. Detail, create/edit and wizard pages: `FlotoFixedView` + `FlotoPageHeader` (wizard adds `MSteps`).
`FlotoFixedView` inside `AdminPage` collapses to zero height.
With `as-table`, use one named slot per column (`#columnKey="{ item, remove }"` giving a `<td>`), not `#list-items`. `FlotoSearchBar` uses `@change="handleSearchChange($event, refreshList)"`, not `v-model`.

### routes-and-navigation
when: You add a route, or write a link, cancel button or `router.push`
stages: fix, review
check: Child paths have no leading `/`, the parent route meta has `breadcrumbKey`, navigation uses `getModuleRoute()`, and there is no `router.back()`
from: .claude/skills/review-pr/references/vue3-standards.md
Child route paths are relative (`${routePrefix}create`, no leading `/`). The parent route meta needs `breadcrumbKey`, or AdminPage crashes on `t(undefined)`. `titleFn` must cope with undefined params.
Build targets with `getModuleRoute()` (from `useModules` or `useModulesStore`), not hardcoded names like `'admin.ticket.list'`. Admin child routes pass ids in `query`, not `params`.
Cancel is `<FlotoLink :to="backRoute" as-button variant="default">`. Never `router.back()`.

### script-setup-shape
when: You write or edit the script block of a .vue file
stages: fix, review
check: The file uses `<script setup>`, has `defineOptions({ name })`, has no `this.`, and imports follow the house order
from: .claude/skills/review-pr/SKILL.md
`<script setup>` only. Options API or `this.` is a blocker. Add `defineOptions({ name: 'ComponentName' })`.
Import order: Vue, vue-router, composables, state helpers, APIs, local `.vue` components.
Vue 3 template syntax only: `#slotName` (not `slot=` / `slot-scope`), `v-model:prop` (not `.sync`), `:deep()` (not `>>>`). `MPopover` needs `#trigger` and `#content` slots. No leftover `console.log`.

### tailwind-in-template
when: You add or change styling
stages: fix, review
check: No inline `style=`, no `@apply`, no hex color and no Less override of an Ant component in the diff
from: .claude/skills/review-pr/references/vue3-standards.md
Put Tailwind utility classes straight in the template. Do not use inline styles and do not use `@apply` in a style block.
Use the semantic classes (`bg-page`, `text-primary`, `text-regular`, `text-error`), never a hardcoded hex color.
Do not override Ant Design components with Less variables. An id pill is `<span class="resource-name-pill">`, not `MTag`.

### impact-before-edit
when: You are about to change a function, component, store action, prop, emit or route name
stages: understand, fix, review
check: The report names the GitNexus impact result (d=1 callers, risk level) for each changed symbol, and `gitnexus_detect_changes` matched the expected scope
from: AGENTS.md
Run `gitnexus_impact({target, direction: "upstream"})` before editing a symbol and report the blast radius. Warn the lead before going on if risk is HIGH or CRITICAL.
All d=1 callers must be updated in the same change. Rename with `gitnexus_rename`, never find-and-replace.
Run `gitnexus_detect_changes()` before a commit. If the index is stale, run `npx gitnexus analyze` first.

### unit-test-layout-and-stubs
when: You add or change a Vitest test
stages: prove, review
check: The test sits in a `__tests__/` folder next to its source, is named `<source-name>.test.js`, has `vi.clearAllMocks()` in `beforeEach`, and reads Floto*/M* stubs with `.attributes()`
from: .claude/skills/write-tests/SKILL.md
Tests are colocated: `views/__tests__/`, `components/__tests__/`, and module-level files at `<module>/__tests__/<module>-routes.test.js`, `<module>-api.test.js`, `<module>-module.test.js`, `config.test.js`. If a test file exists, add `it()` blocks to it; do not create a parallel file.
Use `mountWithPlugins()` and the other helpers in `src/tests/helpers/`. `Floto*` and `M*` are stubbed in `src/tests/setup.js` with no props, so assert with `.attributes('model-value')`, not `.props()`.
A component with v-model must have a test for its `update:*` event. Functions not in `defineExpose` are reached through `wrapper.vm.$.setupState`.

### fix-ships-with-failing-first-test
when: You finish a bug fix or improvement
stages: reproduce, prove
check: A test exists that fails on the old code and passes on the new code; all impacted tests were run; UI fixes have `e2e/task/<task-id>.spec.js` and `e2e/task/<task-id>.plan.md`
from: .claude/skills/bugfix/SKILL.md
Run the tests of the changed file and of its d=1 callers (`npx vitest run <paths> --reporter=verbose`). If no test file exists (check with a direct `ls`, not a piped grep), write one; "manual QA is enough" is not accepted.
For a UI fix, add one Playwright spec at `e2e/task/<task-id>.spec.js` under the `task` project. Reuse `e2e/pages/` and `e2e/fixtures/`; do not write login again. Assert the exact bug condition, not "page loaded".
Write the QA checklist to `e2e/task/<task-id>.plan.md` with each line tagged `[auto]` or `[manual]`. Do not claim a UI fix is verified if you did not run it.

### one-concern-small-pr
when: You prepare the change for review
stages: fix, review
check: `node scripts/pr-size-check.mjs` reports `ok` (at most 400 reviewable lines and 25 files), the diff has one work item, and no tooling or dependency change is mixed in
from: .claude/skills/review-pr/references/pr-size-standard.md
One work item and one concern per PR. Target is 400 reviewable lines and 25 files; above 1,000 lines or 50 files the pipeline fails. Tests do not count toward the limit and belong in the same PR.
Keep `.claude/`, `scripts/`, `pipelines/`, `.husky/`, root configs and `package.json` changes out of a `src/` fix.
PR title: `<Type> <ID>: [<Module>] <what changed>`, for example `Improvement 40927: [Workflow] Workflow Automation UX Enhancements`. A second bug you find goes to follow-ups, not into this change.
