---
name: motadata-itsm-server
title: ServiceOps backend (Flotomate ITSM server)
match: ^motadata-itsm-server
stack: Java 17, Spring Boot 3.5, multi-module Maven, Hibernate 6.6 / Spring Data JPA, PostgreSQL schema-per-tenant, Flyway, NSQ, Hazelcast, Redis, Elasticsearch, Quartz, JUnit 5 + Mockito + AssertJ
---
## Commands
unit test: one class or method: `mvn test -Dtest=UserServiceTest#testCreateUser $FAST`; one module: `mvn test -pl main_service/domain_service $FAST`; all unit tests: `mvn clean test -DtestTag=unit -DtestFailureIgnore=false $FAST` (FAST='-Dcyclonedx.skip=true -Djacoco.skip=true -Dmaven.gitcommitid.skip=true -Dgit.skip=true'; integration tests: `dev-env/run-integration-tests.sh -Dtest=<Class>`, never raw `mvn test`)
build: `mvn clean install -DskipTests $FAST` (compile only: `mvn clean compile -DskipTests $FAST`; one module: `mvn clean install -pl main_service/fs_tickets`)
run locally: `java -jar main_service/main_service_boot/target/boot-hosted-exec.jar --spring.profiles.active=dev` (needs the local build first; the app uses PostgreSQL, NSQ, Hazelcast, Redis and Elasticsearch, configured in `application-dev.properties`)
## Never
- Never edit an existing migration script or a Flyway baseline script; add a new migration instead.
- Never edit generated files: `*_.java` metamodel classes, `target/`, `git.properties`.
- Never change security configuration or multi-tenant isolation logic without explicit permission.
- Never change an API contract without versioning it.
- Never hand-edit a locale file other than `en.json`; the other locales are auto-generated.
- Never schema-qualify a table name in SQL (`apolo.request`); it breaks tenant isolation.
## Principles
### callcontext-first-parameter
when: You write or change any method that reads or writes data.
stages: understand, fix, review
check: Every new or changed data-touching method has `CallContext` as its first parameter and passes it down; no singleton bean holds per-request state.
from: CLAUDE.md, .claude/rules/code-placement.md, .claude/rules/design-smells.md
Tenant and user travel in `CallContext`. Every service method takes it as the first parameter.
Only a stateless, data-agnostic util may skip it.
Do not keep request state in a non-final field of a `@Service` bean; it leaks across requests and tenants.
On pooled or async threads, clear every `ThreadLocal` in a `finally`.

### permission-check-on-every-endpoint
when: You add or change a REST endpoint under `/api`.
stages: fix, prove, review
check: The endpoint path calls `checkPermission(ctx, ...)` with a constant from `FlotoPermissions`, and a test covers the caller without the permission (403).
from: .claude/skills/develop/phases/phase-3-development.md, .claude/skills/develop/references/crud-patterns.md
Every non-public endpoint must check permission. Public endpoints live under `/api/public/*`.
Write operations (create, update, delete) need the check; find the right constant in `FlotoPermissions.java`.
When you override a service lifecycle hook, call `super.xxx()` first so the parent's permission checks still run.

### new-migration-in-release-folder
when: The change needs a schema or data change.
stages: understand, fix, review
check: The diff adds a new file under `db/mixedmigration/tenants/v<release>/` with a version number not used anywhere else, and touches no released migration and nothing under `resources/db/migration/`.
from: .claude/rules/migrations.md
New migrations go in `main_service/main_service_boot/src/main/java/db/mixedmigration/tenants/` under the release folder (e.g. `v8_7_5/`).
The old `src/main/resources/db/migration/{master,tenants}/` is frozen.
Version numbers are unique across all release folders; a duplicate `V{n}` fails boot.
If you change an unreleased versioned migration, also update `db/fresh/D1__fresh.sql` and `D2__fresh.sql`.

### migration-content-rules
when: You write the SQL or Java inside a migration.
stages: fix, review
check: Java migrations extend `FlotoJdbcMigration` and use only the passed `Connection`; `R__` statements are re-runnable; time columns are `BIGINT`.
from: .claude/rules/migrations.md
A Java migration implements only `migrateTenant(Connection conn, String schema)`. Pure JDBC: no Spring beans, no `SpringUtility`, no `ThreadLocalContext`, because the container is down.
Its `package` must equal its folder path. `V45_1__Name.java` runs after SQL `V45`, in a separate transaction, so make it idempotent.
Every statement in a repeatable `R__*.sql` must be safe to run again (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, `CREATE OR REPLACE`).
Store time as `BIGINT` epoch millis, never `DATE` or `TIMESTAMP`.

### module-dependency-direction
when: You decide where new code goes or add an import across modules.
stages: understand, fix, review
check: No new `fs_* -> fs_*` or `cm_* -> fs_*` dependency; `domain_models` imports no service, controller or feature code.
from: .claude/rules/code-placement.md
Logic for one module goes in its `fs_{module}`. Logic used by two or more modules goes in `domain_service` or `cm_*`.
`fs_*` must not depend on another `fs_*`; route through `domain_service`. `cm_*` must not depend on `fs_*`.
`domain_models` holds JPA entities only, no logic. Workflow, analytics, event publish and audit logic lives in `cm_*`, never copied into `fs_*`.

### rest-dto-not-entity
when: You add or change a controller method or a REST DTO field.
stages: fix, review
check: The controller returns an `XxxRest` DTO, has `@JsonView` on the method and body, calls the validate method, and each writable `String` field has `@XssValidation` with `groups`.
from: .claude/rules/java-style.md, .claude/rules/code-placement.md
Never return a JPA entity from REST. REST DTOs (`XxxRest`) live in `common`; the service converts entity to DTO.
Controllers extend `FlotoController`, use the inherited `controllerLogger`, and hold no business logic.
Call `validateCreateRequestBody(rest)` in every `@PostMapping`. PATCH takes `Map<String, Object>`, then `convertToUR(patchMap, XxxRest.class)`, then `validateUpdateRequestBody(rest)`.
Validation annotations without `groups` (`OnCreate.class` / `OnUpdate.class`) are ignored. `id` and audit fields must not be in `FJV.CReq`.

### transaction-then-side-effects
when: You touch a service method that writes to the database and also audits, notifies, publishes an event or calls another system.
stages: understand, fix, review
check: `@Transactional` is only on service-layer public methods; audit, NSQ and other side effects run after commit, not inside the transaction.
from: .claude/rules/performance.md, .claude/skills/develop/phases/phase-3-development.md
`@Transactional` goes on the service layer only, never on controllers, repositories or private methods. `FlotoBaseServiceImpl` already manages it; do not add it on overrides.
Never hold a DB connection across HTTP, file or email work. Never enqueue an NSQ or async message inside a transaction.
Run post-commit work (cache eviction, audit, notify) with `afterCommitExecutor.execute(runnable, true)`.
In CRUD services, put audit in the `*InNonTransaction` hooks, not the transactional hooks.

### floto-exception-with-caller-info
when: You throw, catch or log an error in a service or controller.
stages: fix, review
check: Every new throw is a `FlotoException` (or subclass) with `callContext.buildCallerInfo()` as the first argument; no generic exception, no empty catch.
from: .claude/rules/error-handling.md
Throw in one statement and pass `callContext.buildCallerInfo()` first; `getCallerInfo()` is dead. Fill every placeholder of the `FlotoErrorTemplates` message.
Use the specific type: `FlotoAuthorizationException` for permission denied, `FlotoDataValidationException` for bad input.
Never swallow an exception: log it with the exception as the last argument, then rethrow as a `FlotoException`.
Admin and config changes are recorded with `AuditLogger.addAdminAuditLog(...)`, not the plain logger.

### soft-delete-and-entity-rules
when: You add a custom repository query or change an entity field.
stages: fix, review
check: Every new `@Query` has `removed = false`; enum fields use `EnumType.STRING`; renamed fields have no stale `Entity_.FIELD` constants.
from: .claude/rules/java-style.md, .claude/rules/performance.md
Custom `@Query` methods must add the soft-delete filter (`AND removed = false`); the base repository does not add it.
Use `@Enumerated(EnumType.STRING)`, never `ORDINAL`. Use `FetchType.LAZY` on `@OneToMany` / `@ManyToMany`.
After renaming an entity field, fix all metamodel constants (`Entity_.FIELD`); stale ones still compile but produce wrong JPQL.
Paginate every list query; never an unbounded `findAll()`.

### tests-tagged-and-in-boot-module
when: You write or move a test.
stages: reproduce, prove, review
check: The test is under `main_service/main_service_boot/src/test/java/com/flotomate/boot/`, carries a type tag and a domain tag from `TagConstants`, and is named `XxxTest` (unit) or `XxxIT` (integration).
from: .claude/rules/testing.md, .claude/skills/coverage-analyzer/SKILL.md
All tests live in `main_service_boot`, not in the feature modules. An untagged test runs nowhere.
Unit tests use `@ExtendWith(MockitoExtension.class)` with `@Mock` / `@InjectMocks`; no `@Autowired`, no testing private methods.
Method names are `should<Outcome>_when<Condition>`. Assert on values with AssertJ; `assertNotNull` alone is a weak test.
90% of new or changed methods and branches need a real test.

### integration-tests-through-basetest-and-script
when: You need a test that runs with the full Spring context or hits an endpoint.
stages: reproduce, prove
check: The test class extends `BaseTest`, was run with `dev-env/run-integration-tests.sh`, and leaves no data behind.
from: .claude/rules/testing.md, CLAUDE.md
Extend `BaseTest`; never use `@SpringBootTest` directly. Mock beans with `@MockitoBean`, not the deprecated `@MockBean`.
Build shared data once in `@BeforeAll provisionFixture()` and remove it in `@AfterAll teardownFixture()`; tests never change the fixture.
Every test has a full-sentence `@DisplayName` and every assertion has `.as("business meaning")`. Use the inherited `faker` for emails and names.
Run with the script, not raw `mvn test`: it gives the checkout its own database and port. Elasticsearch is shared, so run one checkout at a time.

### release-port-is-proven
when: The fix must also go onto one or more `releases/*` branches.
stages: fix, prove, review
check: For each release branch the report shows the base SHA, a clean compile, test counts before and after, and the ported test failing without the fix.
from: .claude/skills/cherry-pick-to-release/SKILL.md
A clean cherry-pick proves nothing. On each target: run the affected test on the untouched release first, then port, compile, and run it again.
Prove the ported test fails without the ported fix (negative control).
Work in a separate worktree based on `origin/releases/X`; never guess a branch name or version number.
Never delete an existing test to make a port apply. Tests may live in a different module on older releases. Version bumps go in their own PR.
