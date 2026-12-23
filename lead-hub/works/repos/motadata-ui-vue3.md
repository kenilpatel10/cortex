---
name: motadata-ui-vue3
title: Motadata UI component library
match: ^motadata-ui-vue3
stack: Vue 3 (script setup, JavaScript), Ant Design Vue 4 wrappers, Less, Vite 6, Storybook 10, ESLint 9 with Prettier
---
## Commands
unit test: none found (behaviour is checked by Storybook play stories; npm run storybook:check opens every story against a running Storybook and needs playwright-core)
lint: npm run lint (runs eslint . --fix, so it rewrites files)
run locally: npm run storybook (port 6006; needs the product repo motadata-itsm-frontend-vue3 as a sibling folder with npm install done, or MOTADATA_APP_DIR set to it)
## Never
- Never edit through the product repo's ui/ folder; it is a symlink to this repo's src, so edit here.
- Never publish to surge unless asked; the published Storybook is public.
- Never call a real API, the router or a store from a prototype in src/prototypes/.
- Never target master with Storybook work; stories live on the feat/storybook branch.
## Principles
### one-folder-per-component
when: you add a component or a sub-component
stages: understand, fix, review
check: the new files sit in src/components/<Name>/ and the component is imported and exported in src/components/index.js
from: src/components/index.js, src/components/Button, src/components/Select, src/components/Tags
Each component has a PascalCase folder with <Name>.vue, an index.js and <Name>.stories.js.
Sub-components sit in the same folder (Select has Option.vue and OptGroup.vue).
The folder index.js default-exports a single component, or named-exports several (MSelect, MSelectOption).
Add the export to src/components/index.js too, or the plugin install will not register it.

### m-name-through-define-options
when: you create or rename a component
stages: fix, review
check: the .vue file has defineOptions({ name: 'M<Name>' })
from: src/index.js, src/components/Button/Button.vue, src/components/Select/Select.vue
Every .vue file under src/components sets its name with defineOptions, with an M prefix (MButton, MSelect, MTag).
The install function in src/index.js registers a component only when component.name is set.
A component with no name is silently left out of global registration.

### wrap-ant-and-declare-the-props
when: you change what a component accepts or passes down
stages: understand, fix, review
check: new props are in defineProps and passed to the a-* tag one by one; emitted events are in defineEmits
from: src/components/Button/Button.vue, src/components/Select/Select.vue, src/components/Tags/Tag.vue
Components wrap an Ant Design Vue component imported by name (import { Button as AButton } from 'ant-design-vue').
Props are declared in defineProps and passed to the Ant tag one by one; the rest goes through v-bind="$attrs".
Slots are forwarded by name with a default inside (suffixIcon, notFoundContent in Select).
Other library parts are used through their folders (MIcon, MNoData), not by raw Ant tags.

### popups-use-the-shared-helpers
when: you touch a component that opens a popup, dropdown or panel
stages: understand, fix, review
check: the component still uses useVisibility and withOverlayClass, and still emits show and hide
from: src/composables/toggle.js, src/composables/overlayClass.js, src/components/Select/Select.vue
Open and close state comes from useVisibility(props, emit) in src/composables/toggle.js, which emits show and hide.
Popup class names go through withOverlayClass so the m-overlay marker class is always there.
Select, Dropdown, Popover, Tooltip, AutoComplete, TreeSelect and Datepicker all do this.
Select mounts its popup in the .__panel element when one exists, else document.body.

### behaviour-stories-are-the-tests
when: you fix a bug or change how a component behaves
stages: reproduce, prove, review
check: a story with a name and a play function was added or changed below the "// ── Behaviour" marker in <Name>.stories.js
from: scripts/behaviour-report.cjs, src/components/Button/Button.stories.js
There are no unit test files. Each stories file has a "// ── Behaviour" section.
Each behaviour is a story with name: '<plain sentence>' and a play function using expect, userEvent and within from 'storybook/test'.
Keep the marker text exact; scripts/behaviour-report.cjs finds behaviours by it.
After adding one, run npm run behaviour:report to refresh src/site/behaviour-data.json.

### story-file-shape
when: you add or edit a stories file
stages: fix, review
check: the default export has title '<Group>/<Name>', component, tags: ['autodocs'], and a docs description with Behaviour and Rules lists
from: src/components/Button/Button.stories.js, .storybook/main.js
Titles use one of six groups: General, Layout, Navigation, Data Entry, Data Display, Feedback.
The component description says what the component does and does not do, then lists Behaviour and Rules.
Each prop gets an argTypes description that states its default.
Files must be named *.stories.js to be picked up.

### prove-against-the-product-look
when: you check a visual or behaviour change
stages: reproduce, prove
check: the proof was taken from Storybook running with the product repo present, and npm run storybook:check reported no failed story
from: docs/STORYBOOK-SETUP.md, .storybook/vite.config.js, scripts/storybook-sweep.cjs
Storybook loads the product app's Less variables, design styles and Tailwind from a sibling motadata-itsm-frontend-vue3 checkout.
Without it, components show with the library's own fallback styles, which is not what users see.
npm run storybook:check opens every story in headless Chromium and exits 1 when a story fails to render; pass light for the light theme.

### ant-restyling-lives-in-override-less
when: you change how an Ant component looks
stages: fix, review
check: the style change is in src/style/override/<component>.less and that file is imported in src/style/override/index.less
from: src/style/index.less, src/style/override/index.less
Restyling of Ant components is kept in one Less file per component under src/style/override/ (button.less, select.less, tags.less).
override/index.less imports each one, and src/style/index.less imports that.
Put a new override file in that folder and add its import line.

### prototypes-follow-the-kit-rules
when: the task is a prototype or a change under src/prototypes/
stages: understand, fix, review
check: the files are in src/prototypes/<feature-kebab>/ with <Feature>.vue, data.js and <Feature>.stories.js, and a grep finds no hex colours, rgb(, px font sizes or border-radius
from: prototype-kit/context/rules.md, .claude/skills/prototype/SKILL.md
Build from M* components and the frames in src/prototypes/_kit; do not build your own header or sidebar.
Colours, font sizes and radii come from tokens as var(--token); icons are <MIcon name="..."> only.
Use local state and mock data in data.js with real ITSM values; export Empty, Loading and Error states where they apply.
The story title is 'Prototypes/<Area>/<Feature>'.
