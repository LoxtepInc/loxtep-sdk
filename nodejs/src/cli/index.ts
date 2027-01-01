#!/usr/bin/env node
/**
 * Loxtep CLI — the Enterprise Context Layer.
 * Turns organizational knowledge, expertise, and norms into machine-usable
 * context for AI across heterogeneous systems.
 *
 * Usage: loxtep <command> [options]
 * Help is grouped by customer-facing command areas — see ./help.ts
 */

import { parseArgs } from "node:util";
import { runLogin } from "./commands/login.js";
import { runLogout } from "./commands/logout.js";
import { runWhoami } from "./commands/whoami.js";
import { runApiTokens, runDeployTokens } from "./commands/tokens-cmd.js";
import { runAttach } from "./commands/attach-cmd.js";
import {
  runConfigList,
  runConfigPaths,
  runConfigSet,
  runConfigExportFromDataProduct,
  runConfigExportFromConnector,
} from "./commands/config-cmd.js";
import { runInitCommand } from "./commands/init-cmd.js";
import { runStart } from "./commands/start-cmd.js";
import { runSetup } from "./commands/setup-cmd.js";
import { runBusLogin } from "./commands/bus-cmd.js";
import { createCliClient, requireCliClient } from "./create-cli-client.js";
import {
  runDataProductsList,
  runDataProductsGet,
  runDataProductsQuery,
  runDataProductsTables,
  runDataProductsCreate,
  runDataProductsReadiness,
  runDataProductsPromote,
  runDataProductsArchive,
} from "./commands/data-products-cmd.js";
import { parseDataProductQueryArgs } from "./commands/data-products-query-args.js";
import {
  runDataPlaneIceberg,
  runDataPlaneExport,
  runPrimaryEntity,
  runDefineGlossary,
  runDataContractsUpdate,
  runQualityRules,
  runDeliverySuggestions,
} from "./commands/data-plane-cmd.js";
import { runMetricsRateLimits, runMetricsLog } from "./commands/metrics-cmd.js";
import { runQueueInfo, runQueueCheckpoint } from "./commands/queue-cmd.js";
import {
  runWorkflowsList,
  runWorkflowsGet,
  runWorkflowsCreate,
  runWorkflowsDeploy,
  runWorkflowsPreviewQueryTrigger,
  runWorkflowsRunQueryTrigger,
} from "./commands/workflows-cmd.js";
import { runBundleSave } from "./commands/bundle-cmd.js";
import { runIngestCreate } from "./commands/ingest-cmd.js";
import { runTransformCreate } from "./commands/transform-cmd.js";
import { runDeliveryCreate } from "./commands/delivery-cmd.js";
import { runPush } from "./commands/push-cmd.js";
import { runPlan } from "./commands/plan-cmd.js";
import { runLint } from "./commands/lint-cmd.js";
import {
  runConnectorsList,
  runConnectorsTest,
  runConnectorsCaptureSamples,
  runConnectorsListEntities,
} from "./commands/connectors-cmd.js";
import { runConnectDiscover } from "./commands/connect-discover-cmd.js";
import { runTeamDirectoryDiscover } from "./commands/team-directory-cmd.js";
import { runObserveStatus, runObserveSaveBot } from "./commands/observe-cmd.js";
import {
  runTriggersList,
  runTriggersGet,
  runTriggersCreate,
  runTriggersTest,
  runTriggersResetBackfill,
} from "./commands/triggers-cmd.js";
import { runDomainsList, runDomainsGet } from "./commands/domains-cmd.js";
import { runStandardsList, runStandardsGet } from "./commands/standards-cmd.js";
import {
  runDataContractsList,
  runDataContractsGet,
  runDataContractsCreate,
} from "./commands/data-contracts-cmd.js";
import { runGenerate } from "./commands/generate-cmd.js";
import { runTest } from "./commands/test-cmd.js";
import { runDeploy } from "./commands/deploy-cmd.js";
import {
  runImprovementsListCommand,
  runImprovementsApplyCommand,
  runImprovementsRejectCommand,
} from "./commands/improvements-cmd.js";
import {
  runApprovalsListCommand,
  runApprovalsApproveCommand,
  runApprovalsRejectCommand,
  parseApprovalsListNumericFlags,
} from "./commands/approvals-cmd.js";
import { runApprovalAddCommand } from "./commands/approval-add-cmd.js";
import { requireProject } from "./project-context.js";
import {
  runCdlcTransitionCommand,
  runCdlcReviewQueueCommand,
} from "./commands/cdlc-cmd.js";
import {
  runCandidatesListCommand,
  runCandidatesActCommand,
} from "./commands/candidates-cmd.js";
import {
  runPacksListCommand,
  runPacksActivateCommand,
  runPacksStatusCommand,
} from "./commands/packs-cmd.js";
import {
  PROPOSALS_USAGE,
  runProposalsListCommand,
  runProposalsAcceptCommand,
  runProposalsRejectCommand,
  runProposalsInferDefinitionsCommand,
} from "./commands/proposals-cmd.js";
import {
  DEFINE_USAGE,
  runDefineStatusCommand,
  runDefineEvidenceCommand,
  runDefineListCommand,
  runDefineGetCommand,
  runDefineSubmitShapeCommand,
  runDefineSubmitSemanticCommand,
  runDefineApproveCommand,
  runDefineApplyCommand,
  runDefineWithdrawCommand,
  runDefineSkillCommand,
  runDefineStartProcedureCommand,
  runDefineBatchCommand,
} from "./commands/define-cmd.js";
import {
  runDeploymentsListCommand,
  runDeploymentsGetCommand,
} from "./commands/deployments-cmd.js";
import { runActivityListCommand } from "./commands/activity-cmd.js";
import { runReportCommand } from "./commands/report-cmd.js";
import {
  runInstancesList,
  runInstancesGet,
  runInstancesStreamConfig,
  runInstancesCreate,
  runInstancesUpdate,
  runInstancesRedeployRuntimes,
  runInstancesDeploymentUrls,
  runInstancesRegistration,
  runInstancesRegister,
  parseRegisterTierArgs,
  parseCreateInstanceArgs,
  parseUpdateInstanceArgs,
} from "./commands/instances-cmd.js";
import {
  runBotsList,
  runBotsGet,
  runBotsRegister,
  runBotsUpdate,
  runBotsDeregister,
  runBotsReconcile,
} from "./commands/bots-cmd.js";
import {
  runProjectsList,
  runProjectsGet,
  runProjectsLink,
  runProjectsChanges,
  runProjectsClone,
  runProjectsGithubPullCmd,
  runProjectsGithubPushCmd,
} from "./commands/projects-cmd.js";
import { runStatus } from "./commands/status-cmd.js";
import { runOntologyLinkClassCommand } from "./commands/ontology-cmd.js";
import { printCliHelp } from "./help.js";
import { printCliVersion } from "./version.js";
import { startUpdateCheck, waitForUpdateCheck } from "./update-notifier.js";
import { LoxtepError } from "../errors/base.js";
import { AuthenticationError, AuthorizationError } from "../errors/auth.js";

function printHelp(): void {
  printCliHelp();
}

/** Prefer a one-line auth/API error over a Node stack dump for CLI users. */
function formatCliError(err: unknown): string {
  if (err instanceof AuthenticationError || err instanceof AuthorizationError) {
    return err.message;
  }
  if (err instanceof LoxtepError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

/**
 * Reject unknown positionals/flags (and value flags missing a value) instead of
 * silently ignoring them. Returns false after printing usage and setting exit code 1.
 */
function validateCommandArgs(
  command: string,
  rest: string[],
  spec: { boolean: string[]; value: string[] },
): boolean {
  const usage = `Usage: loxtep ${command} ${[
    ...spec.boolean.map((f) => `[${f}]`),
    ...spec.value.map((f) => `[${f} <value>]`),
  ].join(" ")}`.trimEnd();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (spec.boolean.includes(a)) continue;
    if (spec.value.includes(a)) {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith("-")) {
        console.error(`Missing value for ${a}.\n${usage}`);
        process.exitCode = 1;
        return false;
      }
      i++;
      continue;
    }
    console.error(`Unknown argument for ${command}: ${a}\n${usage}`);
    process.exitCode = 1;
    return false;
  }
  return true;
}

/**
 * Programmatic CLI entry — used by tests and the bin wrapper.
 * Does not read `process.argv` so callers can inject argv.
 */
export async function runCli(argv: string[]): Promise<void> {
  if (argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    return;
  }

  const args = argv;
  const command = args[0];
  const sub = args[1];

  function getArg(name: string): string | undefined {
    const idx = args.indexOf(name);
    return idx >= 0 ? args[idx + 1] : undefined;
  }

  function getArgs(name: string): string[] {
    const values: string[] = [];
    for (let i = 0; i < args.length; i += 1) {
      if (args[i] !== name) continue;
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) {
        values.push('');
      } else {
        values.push(next);
        i += 1;
      }
    }
    return values;
  }

  // Kick off update check early; await in finally so network time overlaps work. Stored in the
  // update-notifier module so early-exit paths elsewhere (e.g. requireCliClient's
  // process.exit(1) when not logged in) can wait for it too — a bare process.exit() skips this
  // finally block entirely, which used to silently swallow the notice for any pre-auth command.
  const updateCheck = startUpdateCheck();

  try {
    if (!command || command === "--help" || command === "-h") {
      printHelp();
      return;
    }

    if (command === "--version" || command === "-V" || command === "version") {
      printCliVersion();
      return;
    }

    await runCommand();
  } finally {
    await updateCheck;
  }

  async function runCommand(): Promise<void> {
  switch (command) {
      case "start": {
        if (args.includes("--help") || args.includes("-h")) {
          console.log(
            "Usage: loxtep start [--client claude|codex|opencode|cursor] [--no-launch]\nInstall the client integration and launch your agent. Requires Node 22.20+.",
          );
        break;
      }
      for (let i = 1; i < args.length; i++) {
          if (args[i] === "--no-launch") continue;
          if (
            args[i] === "--client" &&
            args[i + 1] &&
            !args[i + 1].startsWith("-")
          ) {
            i++;
            continue;
          }
          throw new Error(
            `Unknown or incomplete start option: ${args[i]}. See loxtep start --help.`,
          );
      }
        runStart({
          client: getArg("--client"),
          noLaunch: args.includes("--no-launch"),
        });
      break;
    }
      case "login": {
        if (
          !validateCommandArgs("login", args.slice(1), {
            boolean: ["--console", "--global", "--local"],
            value: ["--email", "--password", "--mfa-code", "--organization-id"],
          })
        )
          break;
        const emailIdx = args.indexOf("--email");
        const passwordIdx = args.indexOf("--password");
        const mfaIdx = args.indexOf("--mfa-code");
        const orgIdx = args.indexOf("--organization-id");
        const scope = args.includes("--global")
          ? "global"
          : args.includes("--local")
            ? "local"
            : undefined;
      await runLogin({
          console: args.includes("--console"),
        email: emailIdx >= 0 ? args[emailIdx + 1] : undefined,
        password: passwordIdx >= 0 ? args[passwordIdx + 1] : undefined,
        mfa_code: mfaIdx >= 0 ? args[mfaIdx + 1] : undefined,
        organization_id: orgIdx >= 0 ? args[orgIdx + 1] : undefined,
        scope,
      });
      break;
    }
      case "logout": {
        if (
          !validateCommandArgs("logout", args.slice(1), {
            boolean: ["--global", "--local"],
            value: [],
          })
        )
          break;
        const scope = args.includes("--global")
          ? "global"
          : args.includes("--local")
            ? "local"
            : undefined;
      await runLogout({ scope });
      break;
    }
      case "whoami":
        if (!validateCommandArgs("whoami", args.slice(1), { boolean: ["--debug"], value: [] })) break;
        await runWhoami({ debug: args.includes("--debug") });
      break;
      case "api-tokens":
        await runApiTokens(args.slice(1));
        break;
      case "deploy-tokens":
        await runDeployTokens(args.slice(1));
        break;
      case "init": {
        const templateIdx = args.indexOf("--template");
        const templateSlug =
          templateIdx >= 0 ? args[templateIdx + 1] : undefined;
        const createRepoIdx = args.indexOf("--create-repo");
        const createRepo =
          createRepoIdx >= 0 ? args[createRepoIdx + 1] || true : undefined;
        const fromRepoIdx = args.indexOf("--from-repo");
      const fromRepo = fromRepoIdx >= 0 ? args[fromRepoIdx + 1] : undefined;
        const nameIdx = args.indexOf("--name");
      const name = nameIdx >= 0 ? args[nameIdx + 1] : undefined;
        const projectIdIdx = args.indexOf("--project-id");
        const projectId =
          projectIdIdx >= 0 ? args[projectIdIdx + 1] : undefined;

      // Attempt to get an authenticated client (don't fail if not logged in)
      const clientResult = await createCliClient().catch(() => null);
      const client = clientResult?.client ?? null;

      const result = await runInitCommand({
        cwd: process.cwd(),
        templateSlug,
        createRepo,
        fromRepo,
        name,
        projectId,
        client,
      });

      for (const line of result.stdout) console.log(line);
      for (const line of result.stderr) console.error(line);
      if (result.exitCode !== 0) process.exitCode = result.exitCode;
      break;
    }
      case "generate":
      await runGenerate();
      break;
      case "setup":
      await runSetup();
      break;
      case "test":
      await runTest();
      break;
      case "deploy": {
        if (!validateCommandArgs("deploy", args.slice(1), { boolean: ["--dry-run"], value: [] })) break;
        const dryRun = args.includes("--dry-run");
      await runDeploy({ dry_run: dryRun });
      break;
    }
      case "lint": {
      await runLint({
          workflow_id: getArg("--workflow"),
      });
      break;
    }
      case "attach": {
      const authResult = await requireCliClient();
      const attachResult = await runAttach(authResult.client, {
          instanceId: getArg("--instance"),
      });
      if (attachResult.stdout.length > 0) {
          attachResult.stdout.forEach((line) => console.log(line));
      }
      if (attachResult.stderr.length > 0) {
          attachResult.stderr.forEach((line) => console.error(line));
      }
      if (attachResult.exitCode !== 0) {
        process.exitCode = attachResult.exitCode;
      }
      break;
    }
      case "link": {
      // Alias for projects link — cloud project ↔ directory bind.
      const linkRef = args[1];
        if (!linkRef || linkRef.startsWith("--")) {
          console.error("Usage: loxtep link <project_id|name> [--path <dir>]");
        process.exitCode = 1;
        break;
      }
      await runProjectsLink(linkRef, {
          path: getArg("--path"),
          debug: args.includes("--debug"),
      });
      break;
    }
      case "projects":
        if (sub === "list") {
        await runProjectsList({
            debug: args.includes("--debug"),
            source: getArg("--source"),
        });
        } else if (sub === "get") {
          const positionalId =
            args[2] && !args[2].startsWith("--") ? args[2] : undefined;
          const flagId = getArg("--project-id");
          const flagIdValid =
            flagId !== undefined && flagId !== "" && !flagId.startsWith("--")
              ? flagId
              : undefined;
          if (flagId !== undefined && flagIdValid === undefined) {
            console.error(
              "Usage: loxtep projects get <id> | projects get --project-id <id>",
            );
            process.exitCode = 1;
          } else if (
            positionalId &&
            flagIdValid &&
            positionalId !== flagIdValid
          ) {
            console.error(
              "projects get: positional <id> and --project-id must match",
            );
            process.exitCode = 1;
          } else if (positionalId || flagIdValid) {
            const projectId = positionalId ?? flagIdValid;
            if (!projectId) {
              console.error(
                "Usage: loxtep projects get <id> | projects get --project-id <id>",
              );
              process.exitCode = 1;
            } else {
              await runProjectsGet(projectId, {
                debug: args.includes("--debug"),
              });
            }
          } else {
            console.error(
              "Usage: loxtep projects get <id> | projects get --project-id <id>",
            );
            process.exitCode = 1;
          }
        } else if (sub === "link" && args[2] && !args[2].startsWith("--")) {
        await runProjectsLink(args[2], {
            path: getArg("--path"),
            debug: args.includes("--debug"),
        });
        } else if (sub === "changes") {
        await runProjectsChanges({
            debug: args.includes("--debug"),
            json: args.includes("--json"),
        });
        } else if (sub === "clone" && args[2] && !args[2].startsWith("--")) {
        const cloneDir =
            args[3] && !args[3].startsWith("--") ? args[3] : undefined;
        await runProjectsClone(args[2], cloneDir, {
            debug: args.includes("--debug"),
        });
        } else if (sub === "pull") {
        await runProjectsGithubPullCmd({
            debug: args.includes("--debug"),
            projectId: getArg("--project-id"),
            instanceId: getArg("--instance-id"),
            commitSha: getArg("--commit-sha"),
            branch: getArg("--branch"),
        });
        } else if (sub === "push") {
        await runProjectsGithubPushCmd({
            debug: args.includes("--debug"),
            projectId: getArg("--project-id"),
            commitMessage: getArg("--message") ?? getArg("--commit-message"),
            branch: getArg("--branch"),
        });
      } else {
        console.error(
            "Usage: loxtep projects list [--source local|remote|all] | projects get <id> | projects get --project-id <id> | projects link <id|name> [--path <dir>] | projects changes [--json] | projects clone <id|name> [dir] | projects pull --instance-id <uuid> [--commit-sha] [--branch] | projects push",
        );
        process.exitCode = 1;
      }
      break;
      case "status": {
      // Cwd-first project workspace status — not `observe status` (bots/queues).
      await runStatus({
          json: args.includes("--json"),
          unpublished: args.includes("--unpublished"),
      });
      break;
    }
      case "bus":
        if (sub === "login") {
        await runBusLogin();
      } else {
          console.error("Usage: loxtep bus login");
        process.exitCode = 1;
      }
      break;
      case "config":
        if (sub === "list") {
        await runConfigList();
        } else if (sub === "paths") {
        await runConfigPaths();
        } else if (sub === "set" && args[2] != null) {
          await runConfigSet(args[2], args[3] ?? "");
        } else if (sub === "export") {
          const fromDpIdx = args.indexOf("--from-data-product");
        const dpId = fromDpIdx >= 0 ? args[fromDpIdx + 1] : undefined;
          const fromConnIdx = args.indexOf("--from-connector");
        const connId = fromConnIdx >= 0 ? args[fromConnIdx + 1] : undefined;
          const fmtArg = getArg("--format");
        const format =
            fmtArg === "json"
              ? "json"
              : fmtArg === "env"
                ? "env"
                : ("sh" as "sh" | "json" | "env");
        if (connId) {
          await runConfigExportFromConnector(connId, { format });
        } else if (dpId) {
          await runConfigExportFromDataProduct(dpId, { format });
        } else {
          console.error(
              "Usage: loxtep config export --from-connector <id> [--format sh|json|env]\n       loxtep config export --from-data-product <id> [--format sh|json|env]",
          );
          process.exitCode = 1;
        }
      } else {
        console.error(
            "Usage: loxtep config list | loxtep config paths | loxtep config set <key> <value> | loxtep config export --from-connector <id> | loxtep config export --from-data-product <id>",
        );
        process.exitCode = 1;
      }
      break;
      case "data-products":
        if (sub === "list") {
          await runDataProductsList({ debug: args.includes("--debug") });
        } else if (sub === "get" && args[2]) {
        await runDataProductsGet(args[2]);
        } else if (sub === "query" && args[2]) {
          const parsed = parseDataProductQueryArgs(args.slice(3));
          if (!parsed.ok) {
            console.error(parsed.message);
            process.exitCode = 1;
          } else if (parsed.mode === "file") {
            const fs = await import("fs/promises");
            const sqlFromFile = (await fs.readFile(parsed.path, "utf-8")).trim();
            await runDataProductsQuery(args[2], sqlFromFile, {
              receipt: parsed.receipt,
            });
          } else {
            await runDataProductsQuery(args[2], parsed.sql, {
              receipt: parsed.receipt,
            });
          }
        } else if (sub === "tables" && args[2]) {
        await runDataProductsTables(args[2]);
        } else if (sub === "create") {
          const name = getArg("--name");
          const domainId = getArg("--domain-id");
          const kind = getArg("--kind") as "source" | "consumer" | undefined;
          const description = getArg("--description");
          if (
            !name ||
            !domainId ||
            !kind ||
            !["source", "consumer"].includes(kind)
          ) {
          console.error(
              "Usage: loxtep data-products create --name <name> --domain-id <uuid> --kind <source|consumer> [--description <text>]",
          );
          process.exitCode = 1;
        } else {
            await runDataProductsCreate({
              name,
              domain_id: domainId,
              kind,
              description,
            });
        }
        } else if (sub === "readiness" && args[2]) {
        await runDataProductsReadiness(args[2]);
        } else if (sub === "promote" && args[2]) {
          const target = getArg("--target") as "silver" | "gold" | undefined;
          if (!target || !["silver", "gold"].includes(target)) {
            console.error(
              "Usage: loxtep data-products promote <id> --target <silver|gold>",
            );
          process.exitCode = 1;
        } else {
          await runDataProductsPromote(args[2], target);
        }
        } else if (sub === "archive" && args[2]) {
          await runDataProductsArchive(args[2], { force: args.includes("--force") });
        } else if (sub === "iceberg") {
        await runDataPlaneIceberg(args.slice(2));
        } else if (sub === "export" && args[2]) {
        await runDataPlaneExport(args.slice(2));
        } else if (sub === "primary-entity" && args[2]) {
          await runPrimaryEntity(args[2], { json: args.includes("--json") });
      } else {
        console.error(
            'Usage: loxtep data-products list | get <id> | create --name ... --domain-id ... | query <id> "SQL" [--receipt] | tables <id> | iceberg ... | export <id> --start <eid> | primary-entity <id> | archive <id> [--force]',
        );
        process.exitCode = 1;
      }
      break;
      case "metrics":
        if (sub === "rate-limits") {
        await runMetricsRateLimits();
        } else if (sub === "log") {
          const id = getArg("--id");
          const valueStr = getArg("--value");
        const value = valueStr != null ? Number(valueStr) : NaN;
        if (!id || Number.isNaN(value)) {
            console.error(
              "Usage: loxtep metrics log --id <id> --value <number> [--tags k=v,...]",
            );
          process.exitCode = 1;
        } else {
          await runMetricsLog({ id, value });
        }
      } else {
        console.error(
            "Usage: loxtep metrics rate-limits | loxtep metrics log --id <id> --value <n>",
        );
        process.exitCode = 1;
      }
      break;
      case "queue":
        if (sub === "info") {
          const queueIdx = args.indexOf("--queue");
        const idOrName = queueIdx >= 0 ? args[queueIdx + 1] : args[2];
        if (!idOrName) {
          console.error(
              "Usage: loxtep queue info <data-product-id> | loxtep queue info --queue <queue-name>",
          );
          process.exitCode = 1;
        } else {
            await runQueueInfo(idOrName, {
              queueName: queueIdx >= 0,
              instanceId: getArg("--instance"),
            });
        }
        } else if (sub === "checkpoint" && args[2]) {
          const botIdx = args.indexOf("--bot");
        const botId = botIdx >= 0 ? args[botIdx + 1] : undefined;
        if (!botId) {
            console.error(
              "Usage: loxtep queue checkpoint <data-product-id> --bot <bot-id>",
            );
          process.exitCode = 1;
        } else {
            await runQueueCheckpoint(args[2], botId, {
              instanceId: getArg("--instance"),
            });
        }
      } else {
        console.error(
            "Usage: loxtep queue info <id> | loxtep queue checkpoint <id> --bot <bot-id>",
        );
        process.exitCode = 1;
      }
      break;
      case "workflows":
        if (sub === "list") {
        await runWorkflowsList({
            project_id: getArg("--project-id"),
            debug: args.includes("--debug"),
        });
        } else if (sub === "get" && args[2]) {
        await runWorkflowsGet(args[2]);
        } else if (sub === "create") {
          const name = getArg("--name");
          const projectId = getArg("--project-id");
          const templateId = getArg("--template-id");
          const description = getArg("--description");
          const workflowType = getArg("--workflow-type") as
            | "ingestion"
            | "enrichment"
            | "delivery"
          | undefined;
          const domainId = getArg("--domain-id");
        if (!name || !projectId) {
          console.error(
              "Usage: loxtep workflows create --name <name> --project-id <id> [--workflow-type ingestion|enrichment|delivery] [--domain-id <id>] [--template-id <id>] [--description <text>]",
          );
          process.exitCode = 1;
        } else {
          await runWorkflowsCreate({
            name,
            project_id: projectId,
            template_id: templateId,
            description,
            workflow_type: workflowType,
            domain_id: domainId,
          });
        }
        } else if (sub === "deploy") {
          const usage = "Usage: loxtep workflows deploy --project-id <id> [--instance-id <id>] [--expected-environment-key <key>] [--version-id <id>] [--force] [--json]\nThis deploys the whole project; a workflow ID is not supported.";
          let values;
          try {
            ({ values } = parseArgs({
              args: args.slice(2),
              options: {
                "project-id": { type: "string" },
                "instance-id": { type: "string" },
                "expected-environment-key": { type: "string" },
                "version-id": { type: "string" },
                force: { type: "boolean" },
                json: { type: "boolean" },
              },
            }));
          } catch (err) {
            console.error(`${formatCliError(err)}\n${usage}`);
            process.exitCode = 1;
            return;
          }
          if (!values["project-id"]) {
            console.error(usage);
            process.exitCode = 1;
            return;
          }
          await runWorkflowsDeploy({
            project_id: values["project-id"],
            instance_id: values["instance-id"],
            expected_environment_key: values["expected-environment-key"],
            version_id: values["version-id"],
            force_redeploy: values.force ?? false,
          });
        } else if (sub === "preview-query-trigger") {
          const workflowId = getArg("--workflow-id");
          const query = getArg("--query");
          const limitRaw = getArg("--limit");
          const primaryKeyRaw = getArg("--primary-key");
        const primary_key = primaryKeyRaw
          ? primaryKeyRaw
                .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
          const limit =
            limitRaw != null && limitRaw !== "" ? Number(limitRaw) : undefined;
          const mode = getArg("--mode");
          const startAt = getArg("--start-at");
          const maxWindow = getArg("--max-window");
          const overlap = getArg("--overlap");
          const hasWindow = Boolean(startAt || maxWindow || overlap);
          const modeIsValid =
            mode === undefined ||
            mode === "snapshot" ||
            mode === "incremental" ||
            mode === "stream";
          if (
            !workflowId ||
            !modeIsValid ||
            (hasWindow && !startAt) ||
            (limitRaw != null && limitRaw !== "" && Number.isNaN(limit))
          ) {
          console.error(
              "Usage: loxtep workflows preview-query-trigger --workflow-id <uuid> [--project-id <uuid>] [--query <sql>] [--limit N] [--primary-key a,b] [--mode snapshot|incremental|stream] [--start-at <iso>] [--max-window <duration>] [--overlap <duration>]",
          );
          process.exitCode = 1;
        } else {
          await runWorkflowsPreviewQueryTrigger({
            workflow_id: workflowId,
              project_id: getArg("--project-id"),
            query,
            primary_key,
            mode,
            incremental: startAt
              ? {
                  start_at: startAt,
                  ...(maxWindow ? { max_window: maxWindow } : {}),
                  ...(overlap ? { overlap } : {}),
                }
              : undefined,
            limit,
          });
        }
        } else if (sub === "run-query-trigger") {
          const workflowId = getArg("--workflow-id");
          const query = getArg("--query");
          const primaryKeyRaw = getArg("--primary-key");
        const primary_key = primaryKeyRaw
          ? primaryKeyRaw
                .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
          const sinkDataProductId = getArg("--sink-data-product-id");
        if (!workflowId) {
          console.error(
              "Usage: loxtep workflows run-query-trigger --workflow-id <uuid> [--project-id <uuid>] [--sink-data-product-id <uuid>]",
          );
          process.exitCode = 1;
        } else {
          await runWorkflowsRunQueryTrigger({
            workflow_id: workflowId,
              project_id: getArg("--project-id"),
            query,
            primary_key,
            sink_data_product_id: sinkDataProductId,
          });
        }
      } else {
        console.error(
            "Usage: loxtep workflows list [--project-id <id>] | get <id> | create --name <name> --project-id <id> | deploy --project-id <id> --instance-id <id> | preview-query-trigger --workflow-id <uuid> | run-query-trigger --workflow-id <uuid>",
        );
        process.exitCode = 1;
      }
      break;
      case "bundle":
        if (sub === "save") {
        await runBundleSave({
            file: getArg("--file"),
            project_id: getArg("--project-id"),
            dry_run: args.includes("--dry-run"),
        });
      } else {
          console.error(
            "Usage: loxtep bundle save [--file .loxtep/sdk-ingest-bundle.json] [--project-id <id>] [--dry-run]",
          );
        process.exitCode = 1;
      }
      break;
      case "ingest":
        if (sub === "create" || sub === "provision") {
          if (sub === "provision") {
            console.error(
              "Note: `loxtep ingest provision` is deprecated; use `loxtep ingest create`.",
            );
        }
        await runIngestCreate({
            name: getArg("--name"),
            domain_id: getArg("--domain-id"),
            workflow_name: getArg("--workflow-name"),
            project_id: getArg("--project-id"),
            instance_id: getArg("--instance-id"),
            connector_id: getArg("--connector-id"),
            dry_run: args.includes("--dry-run"),
            deploy: args.includes("--deploy"),
            no_deploy: args.includes("--no-deploy"),
            iceberg: args.includes("--iceberg"),
            transport_mode: getArg("--transport-mode"),
        });
      } else {
        console.error(
            "Usage: loxtep ingest create [--name app-events] [--domain-id <id>] [--connector-id <id>] [--transport-mode default|fast|volume] [--iceberg] [--dry-run] [--deploy]",
        );
        process.exitCode = 1;
      }
      break;
      case "transform":
        if (sub === "create") {
          const from = getArg("--from");
        if (!from) {
          console.error(
              "Usage: loxtep transform create --from <upstream-dp> [--name cleaned-…] [--domain-id <id>] [--transport-mode default|fast|volume] [--dry-run]",
          );
          process.exitCode = 1;
        } else {
          await runTransformCreate({
            from,
              name: getArg("--name"),
              project_id: getArg("--project-id"),
              domain_id: getArg("--domain-id"),
              dry_run: args.includes("--dry-run"),
              transport_mode: getArg("--transport-mode"),
          });
        }
      } else {
        console.error(
            "Usage: loxtep transform create --from <upstream-dp> [--name cleaned-…] [--transport-mode default|fast|volume] [--dry-run]",
        );
        process.exitCode = 1;
      }
      break;
      case "delivery":
        if (sub && ["suggest", "suggestions", "accept", "dismiss"].includes(sub)) {
          await runDeliverySuggestions(args.slice(1));
        } else if (sub === "create") {
          const from = getArg("--from");
          const connectorId = getArg("--connector-id");
        if (!from || !connectorId) {
          console.error(
              "Usage: loxtep delivery create --from <dp-name> --connector-id <id> [--table schema.table] [--name …] [--transport-mode default|fast|volume] [--dry-run]",
          );
          process.exitCode = 1;
        } else {
          await runDeliveryCreate({
            from,
            connector_id: connectorId,
              name: getArg("--name"),
              project_id: getArg("--project-id"),
              domain_id: getArg("--domain-id"),
              table: getArg("--table"),
              schema: getArg("--schema"),
              primary_key: getArg("--primary-key"),
              dry_run: args.includes("--dry-run"),
              transport_mode: getArg("--transport-mode"),
          });
        }
      } else {
        console.error(
            "Usage: loxtep delivery create --from <dp-name> --connector-id <id> [--table schema.table] [--name …] [--transport-mode default|fast|volume] [--dry-run]",
        );
        process.exitCode = 1;
      }
      break;
      case "plan":
      await runPlan({
          project_id: getArg("--project-id"),
          workflow_id: getArg("--workflow-id"),
          json: args.includes("--json"),
      });
      break;
      case "push":
      await runPush({
          project_id: getArg("--project-id"),
          instance_id: getArg("--instance-id"),
          workflow_id: getArg("--workflow-id"),
          dry_run: args.includes("--dry-run"),
          skip_reindex: args.includes("--skip-reindex"),
          plan: args.includes("--plan"),
          strict: args.includes("--strict"),
          plan_digest_flag: args.includes("--plan-digest"),
          plan_digest: getArg("--plan-digest"),
          json: args.includes("--json"),
          declarations_only: args.includes("--declarations-only"),
          targets: getArgs("--target"),
          remove_targets: getArgs("--remove-target"),
          renames: getArgs("--rename"),
      });
      break;
      case "connect":
        if (sub === "discover") {
          await runConnectDiscover(
            {
              apply: args.includes("--apply"),
              include_stdio:
                args.includes("--include-stdio") ||
                args.includes("--include_stdio"),
              json: args.includes("--json"),
            },
            { debug: args.includes("--debug") },
          );
        } else {
          console.error(
            [
              "Usage:",
              "  loxtep connect discover [--json]",
              "  loxtep connect discover --apply [--include-stdio] [--json]",
            ].join("\n"),
          );
          process.exitCode = 1;
        }
        break;
      case "team":
        if (sub === "directory" && args[2] === "discover") {
          await runTeamDirectoryDiscover(
            {
              csv: getArg("--csv"),
              connector_id: getArg("--connector-id"),
              org_email_domain: getArg("--org-email-domain"),
              json: args.includes("--json"),
            },
            { debug: args.includes("--debug") },
          );
        } else {
          console.error(
            [
              "Usage:",
              "  loxtep team directory discover --csv <path> [--json]",
              "  loxtep team directory discover --connector-id <uuid> [--json]",
            ].join("\n"),
          );
          process.exitCode = 1;
        }
        break;
      case "connectors":
        if (sub === "list") {
          await runConnectorsList(
            { type: getArg("--type") },
            { debug: args.includes("--debug") },
          );
        } else if (sub === "test" && args[2]) {
          await runConnectorsTest(args[2], { debug: args.includes("--debug") });
      } else if (
          (sub === "list-entities" || sub === "list_entities") &&
        args[2]
      ) {
          await runConnectorsListEntities(args[2], {
            debug: args.includes("--debug"),
          });
      } else if (
          (sub === "capture-samples" || sub === "capture_samples") &&
        args[2]
      ) {
          const limitRaw = getArg("--limit");
          const limit =
            limitRaw != null && limitRaw !== "" ? Number(limitRaw) : undefined;
        await runConnectorsCaptureSamples(
          {
            connector_id: args[2],
              entity_type: getArg("--entity-type") ?? getArg("--entity"),
            limit: Number.isFinite(limit) ? limit : undefined,
          },
            { debug: args.includes("--debug") },
        );
      } else {
        console.error(
          [
              "Usage:",
              "  loxtep connectors list [--type sdk]",
              "  loxtep connectors test <connector_id>",
              "  loxtep connectors list-entities <connector_id>",
              "  loxtep connectors capture-samples <connector_id> --entity-type <name> [--limit N]",
            ].join("\n"),
        );
        process.exitCode = 1;
      }
      break;
      case "observe":
        if (sub === "status") {
        await runObserveStatus({ range: getArg("--range") });
      } else if (sub === "save-bot") {
        await runObserveSaveBot(args[2], {
          instanceId: getArg("--instance"),
          paused: getArg("--paused"),
        });
      } else {
          console.error(
            "Usage: loxtep observe status [--range minute_15|hour|hour_6|day|week]\n" +
              "  loxtep observe save-bot <bot-id> --paused true|false --instance <uuid>",
          );
        process.exitCode = 1;
      }
      break;
      case "triggers":
        if (sub === "list") {
        await runTriggersList({
            debug: args.includes("--debug"),
            project_id: getArg("--project-id"),
            workflow_id: getArg("--workflow-id"),
        });
        } else if (sub === "get" && args[2]) {
        await runTriggersGet(args[2], {
            project_id: getArg("--project-id"),
            workflow_id: getArg("--workflow-id"),
        });
        } else if (sub === "create") {
          const name = getArg("--name");
          const type = getArg("--type");
          const key = getArg("--key");
          const data = getArg("--data");
          const projectId = getArg("--project-id");
          const workflowId = getArg("--workflow-id");
        if (!name || !type || !key || !projectId || !workflowId) {
          console.error(
              "Usage: loxtep triggers create --project-id <id> --workflow-id <id> --name <name> --type <database|api|webhook|file> --key <key> [--data <json>]\n" +
                "Prefer: loxtep ingest create",
          );
          process.exitCode = 1;
        } else {
          await runTriggersCreate({
            name,
            type,
            key,
              data: data ?? "{}",
            project_id: projectId,
            workflow_id: workflowId,
          });
        }
        } else if (sub === "test" && args[2]) {
        await runTriggersTest(args[2], {
            project_id: getArg("--project-id"),
            workflow_id: getArg("--workflow-id"),
        });
        } else if (sub === "reset-backfill" && args[2]) {
        await runTriggersResetBackfill(args[2], {
            project_id: getArg("--project-id"),
            instance_id: getArg("--instance-id"),
            rebaseline_config_hash: args.includes("--rebaseline-config-hash"),
        });
      } else {
        console.error(
            "Usage: loxtep triggers list [--project-id <id>] [--workflow-id <id>] | get <id> [--project-id <id>] [--workflow-id <id>] | create --project-id <id> --workflow-id <id> --name … | test <id> | reset-backfill <connection_id> [--rebaseline-config-hash] [--project-id <id>] [--instance-id <id>]",
        );
        process.exitCode = 1;
      }
      break;
      case "domains":
        if (sub === "list") {
          await runDomainsList({ debug: args.includes("--debug") });
        } else if (sub === "get" && args[2]) {
        await runDomainsGet(args[2]);
      } else {
          console.error("Usage: loxtep domains list | loxtep domains get <id>");
        process.exitCode = 1;
      }
      break;
      case "standards":
        if (sub === "list") {
          await runStandardsList({ debug: args.includes("--debug") });
        } else if (sub === "get" && args[2]) {
        await runStandardsGet(args[2]);
      } else {
          console.error(
            "Usage: loxtep standards list | loxtep standards get <id>",
          );
        process.exitCode = 1;
      }
      break;
      case "data-contracts":
        if (sub === "list") {
          await runDataContractsList({ debug: args.includes("--debug") });
        } else if (sub === "get" && args[2]) {
        await runDataContractsGet(args[2]);
        } else if (sub === "create") {
          const dpId = getArg("--data-product-id");
          const name = getArg("--name");
        if (!dpId || !name) {
          console.error(
              "Usage: loxtep data-contracts create --data-product-id <id> --name <name> [--description <text>]",
          );
          process.exitCode = 1;
        } else {
            const schemaVersionId = getArg("--schema-version-id");
          await runDataContractsCreate({
            data_product_id: dpId,
            name,
              description: getArg("--description"),
              ...(schemaVersionId
                ? { schema_version_id: schemaVersionId }
                : {}),
          });
        }
        } else if (sub === "update" && args[2]) {
        await runDataContractsUpdate(args.slice(2));
      } else {
        console.error(
            "Usage: loxtep data-contracts list | get <id> | create --data-product-id <id> --name <name>",
        );
        console.error(
            "Bind an existing contract with PUT /dataproducts/datacontracts/{id} (schema_ref or schema_version_id).",
        );
        process.exitCode = 1;
      }
      break;
      case "promises":
        console.warn(
          'Warning: "promises" is deprecated; use "data-contracts" (same behavior).',
        );
        if (sub === "list") {
          await runDataContractsList({ debug: args.includes("--debug") });
        } else if (sub === "get" && args[2]) {
        await runDataContractsGet(args[2]);
      } else {
          console.error(
            "Usage: loxtep data-contracts list | loxtep data-contracts get <id>",
          );
        process.exitCode = 1;
      }
      break;
      case "improvements": {
      const authResult = await requireCliClient();
        if (sub === "list") {
          const statusFilter = getArg("--status");
          const workflowFilter = getArg("--workflow");
        const result = await runImprovementsListCommand(authResult.client, {
          status: statusFilter,
          workflow_name: workflowFilter,
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "apply" && args[2]) {
          const result = await runImprovementsApplyCommand(
            authResult.client,
            args[2],
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "reject" && args[2]) {
          const result = await runImprovementsRejectCommand(
            authResult.client,
            args[2],
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep improvements list [--status proposed|applied|rejected] [--workflow <name>]\n" +
              "       loxtep improvements apply <id>\n" +
              "       loxtep improvements reject <id>",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "approval": {
        if (sub !== "add") {
          console.error(
            "Usage: loxtep approval add --workflow <id> --after <entity-id> --name <name> --channel <channel> --timeout-hours <n> [--project-id <id>]",
          );
          process.exitCode = 1;
          break;
        }
        const project = requireProject(process.cwd());
        const projectId = getArg("--project-id") ?? (project.ok ? project.project.project_id : undefined);
        if (!projectId && !project.ok) {
          console.error(project.failure.message);
          process.exitCode = 1;
          break;
        }
        const authResult = await requireCliClient();
        const result = await runApprovalAddCommand(authResult.client, {
          workflowId: getArg("--workflow"),
          after: getArg("--after"),
          name: getArg("--name"),
          channel: getArg("--channel"),
          timeoutHours: getArg("--timeout-hours"),
          projectId,
          organizationId: project.ok ? project.project.organization_id : undefined,
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        break;
      }
      case "approvals": {
      const authResult = await requireCliClient();
        const orgId = getArg("--organization-id");
        if (sub === "list") {
          const statusFilter = getArg("--status");
        const pageFlags = parseApprovalsListNumericFlags({
            page: getArg("--page"),
            page_size: getArg("--page-size"),
        });
        if (!pageFlags.ok) {
          console.error(pageFlags.error);
          process.exitCode = 1;
          break;
        }
        const result = await runApprovalsListCommand(authResult.client, {
          status: statusFilter,
          organization_id: orgId,
          page: pageFlags.page,
          page_size: pageFlags.page_size,
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "approve" && args[2]) {
          const result = await runApprovalsApproveCommand(
            authResult.client,
            args[2],
            {
          organization_id: orgId,
              response: getArg("--response"),
              form_response_json: getArg("--form-response"),
            },
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "reject" && args[2]) {
          const result = await runApprovalsRejectCommand(
            authResult.client,
            args[2],
            {
          organization_id: orgId,
              response: getArg("--response"),
              form_response_json: getArg("--form-response"),
            },
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep approvals list [--status pending|approved|rejected|expired] [--page N] [--page-size N] [--organization-id <id>]\n" +
              "       loxtep approvals approve <approval_request_id> [--response <val>] [--form-response <json>] [--organization-id <id>]\n" +
              "       loxtep approvals reject <approval_request_id> [--response <val>] [--form-response <json>] [--organization-id <id>]",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "ontology": {
      const authResult = await requireCliClient();
        if (sub === "link-class") {
          const result = await runOntologyLinkClassCommand(
            authResult.client,
            args,
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep ontology link-class --source-uri <uri> --predicate-uri <uri> --target-uri <uri> [--description <text>] [--organization-id <id>]",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "packs": {
      const authResult = await requireCliClient();
        const orgId = getArg("--organization-id");
        if (sub === "list") {
        const result = await runPacksListCommand(authResult.client);
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "activate" && args[2]) {
          const result = await runPacksActivateCommand(
            authResult.client,
            args[2],
            {
          organization_id: orgId,
            },
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "status") {
        const result = await runPacksStatusCommand(authResult.client);
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep packs list\n" +
              "       loxtep packs activate <pack_id> [--organization-id <id>]\n" +
              "       loxtep packs status",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "proposals": {
      const authResult = await requireCliClient();
        const printResult = (result: {
          exitCode: number;
          stdout: string[];
          stderr: string[];
        }) => {
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      };
        if (sub === "list") {
          const page = getArg("--page");
          const pageSize = getArg("--page-size");
        printResult(
          await runProposalsListCommand(authResult.client, {
              disposition: getArg("--disposition") ?? "pending",
              proposal_type: getArg("--proposal-type"),
              data_product_id: getArg("--data-product-id"),
            page: page ? Number(page) : undefined,
            page_size: pageSize ? Number(pageSize) : undefined,
            }),
        );
        } else if (sub === "accept" && args[2]) {
        printResult(
          await runProposalsAcceptCommand(authResult.client, args[2], {
              definition: getArg("--definition"),
              resolution_note: getArg("--resolution-note"),
            }),
        );
        } else if (sub === "reject" && args[2]) {
        printResult(
          await runProposalsRejectCommand(authResult.client, args[2], {
              resolution_note: getArg("--resolution-note"),
            }),
          );
        } else if (sub === "infer-definitions") {
          const ids = args.slice(2).filter((a) => a && !a.startsWith("--"));
          printResult(
            await runProposalsInferDefinitionsCommand(authResult.client, ids),
        );
      } else {
        console.error(PROPOSALS_USAGE);
        process.exitCode = 1;
      }
      break;
    }
      case "define": {
      const authResult = await requireCliClient();
        const printResult = (result: {
          exitCode: number;
          stdout: string[];
          stderr: string[];
        }) => {
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      };
        if (sub === "status" && args[2]) {
        printResult(await runDefineStatusCommand(authResult.client, args[2]));
        } else if (sub === "evidence" && args[2]) {
          printResult(
            await runDefineEvidenceCommand(authResult.client, args[2]),
          );
        } else if (sub === "list") {
        printResult(
          await runDefineListCommand(authResult.client, {
              data_product_id: getArg("--data-product-id"),
              disposition: getArg("--disposition"),
              proposal_type: getArg("--proposal-type"),
            }),
        );
        } else if (sub === "get" && args[2]) {
        printResult(await runDefineGetCommand(authResult.client, args[2]));
        } else if (sub === "submit-shape" && args[2]) {
        printResult(
          await runDefineSubmitShapeCommand(authResult.client, args[2], {
              definition_json: getArg("--definition"),
              rationale: getArg("--rationale"),
              base_revision: getArg("--base-revision"),
              evidence_refs: getArg("--evidence-refs"),
            }),
        );
        } else if (sub === "submit-semantic" && args[2]) {
        printResult(
          await runDefineSubmitSemanticCommand(authResult.client, args[2], {
              definition_json: getArg("--definition"),
              rationale: getArg("--rationale"),
            }),
          );
        } else if (sub === "approve" && args[2]) {
          printResult(
            await runDefineApproveCommand(authResult.client, args[2]),
        );
        } else if (sub === "apply" && args[2]) {
        printResult(await runDefineApplyCommand(authResult.client, args[2]));
        } else if (sub === "withdraw" && args[2]) {
          printResult(
            await runDefineWithdrawCommand(authResult.client, args[2]),
          );
        } else if (sub === "skill") {
        printResult(await runDefineSkillCommand(authResult.client));
        } else if (sub === "start-procedure" && args[2]) {
          printResult(
            await runDefineStartProcedureCommand(authResult.client, args[2]),
          );
        } else if (sub === "batch") {
        printResult(
          await runDefineBatchCommand(authResult.client, {
              data_product_ids: getArg("--data-product-ids"),
              action: getArg("--action"),
            }),
        );
        } else if (sub === "glossary" || sub === "apply-glossary") {
        await runDefineGlossary(args.slice(1));
      } else {
        console.error(DEFINE_USAGE);
        process.exitCode = 1;
      }
      break;
    }
      case "cdlc": {
      const authResult = await requireCliClient();
        const orgId = getArg("--organization-id");
        if (sub === "transition" && args[2]) {
          const result = await runCdlcTransitionCommand(
            authResult.client,
            args[2],
            {
              from: getArg("--from"),
              to: getArg("--to"),
          organization_id: orgId,
              actor: getArg("--actor"),
              owner: getArg("--owner"),
            },
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "review-queue") {
        const result = await runCdlcReviewQueueCommand(authResult.client, {
          organization_id: orgId,
            domain_id: getArg("--domain-id"),
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep cdlc transition <artifact_ref> --from <state> --to <state> [--actor <id>] [--owner <id>] [--organization-id <id>]\n" +
              "       loxtep cdlc review-queue [--domain-id <id>] [--organization-id <id>]\n" +
              "States: draft | in_review | approved | deployed | retired",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "candidates": {
      const authResult = await requireCliClient();
        const orgId = getArg("--organization-id");
        if (sub === "list") {
        const result = await runCandidatesListCommand(authResult.client, {
            candidate_type: getArg("--type"),
            status: getArg("--status"),
            mining_run_id: getArg("--mining-run-id"),
          organization_id: orgId,
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "act" && args[2]) {
          const result = await runCandidatesActCommand(
            authResult.client,
            args[2],
            {
              action: getArg("--action"),
          organization_id: orgId,
              rationale: getArg("--rationale"),
              actor: getArg("--actor"),
            },
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep candidates list [--type <type>] [--status candidate|approved|rejected] [--mining-run-id <id>] [--organization-id <id>]\n" +
              "       loxtep candidates act <candidate_id> --action approve|reject [--rationale <text>] [--actor <id>] [--organization-id <id>]\n" +
              "Types: semantic_conflict | procedure | promotion | entity_fact\n" +
              "approve routes the candidate into CDLC in_review; reject discards it.",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "deployments": {
      const authResult = await requireCliClient();
        if (sub === "list") {
          const pageStr = getArg("--page");
          const pageSizeStr = getArg("--page-size");
        const page = pageStr != null ? parseInt(pageStr, 10) : undefined;
          const page_size =
            pageSizeStr != null ? parseInt(pageSizeStr, 10) : undefined;
        const result = await runDeploymentsListCommand(authResult.client, {
            project_id: getArg("--project-id"),
            instance_id: getArg("--instance-id"),
            workflow_id: getArg("--workflow-id"),
            status: getArg("--status"),
          page: page != null && !Number.isNaN(page) ? page : undefined,
            page_size:
              page_size != null && !Number.isNaN(page_size)
                ? page_size
                : undefined,
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        } else if (sub === "get" && args[2]) {
          const result = await runDeploymentsGetCommand(
            authResult.client,
            args[2],
            {
              include_versions: args.includes("--include-versions"),
              project_id: getArg("--project-id"),
            },
          );
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep deployments list [--project-id <id>] [--instance-id <id>] [--workflow-id <id>] [--status pending|in_progress|deployed|failed|rolled_back|archived]\n" +
              "       loxtep deployments get <deployment_id> [--project-id <id>] [--include-versions]",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "activity": {
      const authResult = await requireCliClient();
        if (sub === "list") {
          const sourceFilter = getArg("--source");
          const actorFilter = getArg("--actor");
          const resourceTypeFilter = getArg("--resource-type");
          const fromFilter = getArg("--from");
          const toFilter = getArg("--to");
          const limitStr = getArg("--limit");
        const limit = limitStr != null ? parseInt(limitStr, 10) : undefined;
        const result = await runActivityListCommand(authResult.client, {
          source: sourceFilter,
          actor: actorFilter,
          resource_type: resourceTypeFilter,
          from: fromFilter,
          to: toFilter,
          limit: limit != null && !Number.isNaN(limit) ? limit : undefined,
        });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      } else {
        console.error(
            "Usage: loxtep activity list [--source cli|sdk|mcp|ui] [--actor <id>] [--resource-type <type>] [--from <date>] [--to <date>] [--limit <n>]",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "report": {
        const file = getArg("--file");
        if ((sub && !sub.startsWith("-")) || !file) {
          console.error(
            "Usage: loxtep report --file <path>\n" +
              "       loxtep report --file -\n" +
              "The JSON file is one report: title, summary, what_happened, surface, and command_or_operation.\n" +
              "The command prints the submission id. It does not print an issue URL.",
          );
          process.exitCode = 1;
          break;
        }
        const authResult = await requireCliClient();
        const result = await runReportCommand(authResult.client, { file });
        for (const line of result.stdout) console.log(line);
        for (const line of result.stderr) console.error(line);
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
        break;
      }
      case "instances": {
        if (sub === "list") {
          await runInstancesList({ debug: args.includes("--debug") });
        } else if (sub === "get" && args[2]) {
        await runInstancesGet(args[2]);
        } else if (sub === "stream-config") {
          const maybeId =
            args[2] && !args[2].startsWith("-") ? args[2] : undefined;
        await runInstancesStreamConfig(maybeId);
        } else if (sub === "create") {
        try {
          const input = parseCreateInstanceArgs(args.slice(2));
          await runInstancesCreate(input);
        } catch (err) {
          console.error((err as Error).message);
          process.exitCode = 1;
        }
        } else if (sub === "update") {
        try {
            const { instanceId, input } = parseUpdateInstanceArgs(
              args.slice(2),
            );
          await runInstancesUpdate(instanceId, input);
        } catch (err) {
          console.error((err as Error).message);
          process.exitCode = 1;
        }
        } else if (
          sub === "redeploy-runtimes" &&
          args[2] &&
          !args[2].startsWith("-")
        ) {
        await runInstancesRedeployRuntimes(args[2]);
        } else if (sub === "deployment-urls") {
        await runInstancesDeploymentUrls();
        } else if (sub === "register") {
          const roleArn = getArg("--cross-account-role-arn");
          const region = getArg("--region");
        if (!roleArn) {
          console.error(
              "Usage: loxtep instances register --cross-account-role-arn <arn> [--region <region>] [--meter-role-arn <arn> --bus-lifecycle-role-arn <arn>] [--workflow-deploy-role-arn <arn> --attach-control-plane]",
          );
          process.exitCode = 1;
        } else {
          let tiers;
          try {
            tiers = parseRegisterTierArgs(args);
          } catch (err) {
            console.error((err as Error).message);
            process.exitCode = 1;
            return;
          }
          await runInstancesRegister(roleArn, region, {}, tiers);
        }
        } else if (sub === "registration") {
        await runInstancesRegistration();
      } else {
        console.error(
            "Usage: loxtep instances list | get <id> | stream-config [<id>] | create --name ... --region ... --type ... | update <id> ... | redeploy-runtimes <id> | deployment-urls | register --cross-account-role-arn <arn> | registration",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "bots": {
        const instanceFlag = getArg("--instance");
        if (sub === "list") {
        await runBotsList(instanceFlag);
        } else if (sub === "get") {
          const botId =
            getArg("--bot-id") ||
            (args[2] && !args[2].startsWith("-") ? args[2] : undefined);
        if (!botId) {
            console.error(
              "Usage: loxtep bots get --instance <id> --bot-id <bot_id>",
            );
          process.exitCode = 1;
        } else {
          await runBotsGet(instanceFlag, botId);
        }
        } else if (sub === "register") {
          const name = getArg("--name");
          const lambdaName = getArg("--lambda-name");
        if (!name || !lambdaName) {
          console.error(
              "Usage: loxtep bots register --instance <id> --name <n> --lambda-name <fn> [--slug …] [--schedule …] [--paused|--unpaused]",
          );
          process.exitCode = 1;
        } else {
            const paused = args.includes("--unpaused")
            ? false
              : args.includes("--paused")
              ? true
              : undefined;
            const batchRaw = getArg("--batch-size");
          await runBotsRegister(instanceFlag, {
            name,
            lambda_name: lambdaName,
              slug: getArg("--slug"),
              description: getArg("--description"),
              source_queue: getArg("--source-queue"),
              destination_queue: getArg("--destination-queue"),
              error_queue: getArg("--error-queue"),
              schedule: getArg("--schedule"),
            batch_size: batchRaw ? Number(batchRaw) : undefined,
            paused,
          });
        }
        } else if (sub === "update") {
          const botId = getArg("--bot-id");
        if (!botId) {
          console.error(
              "Usage: loxtep bots update --instance <id> --bot-id <bot_id> [--name …] [--lambda-name …] …",
          );
          process.exitCode = 1;
        } else {
            const paused = args.includes("--unpaused")
            ? false
              : args.includes("--paused")
              ? true
              : undefined;
            const batchRaw = getArg("--batch-size");
          await runBotsUpdate(instanceFlag, botId, {
              name: getArg("--name"),
              lambda_name: getArg("--lambda-name"),
              description: getArg("--description"),
              source_queue: getArg("--source-queue"),
              destination_queue: getArg("--destination-queue"),
              error_queue: getArg("--error-queue"),
              schedule: getArg("--schedule"),
            batch_size: batchRaw ? Number(batchRaw) : undefined,
            paused,
          });
        }
        } else if (sub === "deregister") {
          const botId = getArg("--bot-id");
        if (!botId) {
            console.error(
              "Usage: loxtep bots deregister --instance <id> --bot-id <bot_id>",
            );
          process.exitCode = 1;
        } else {
          await runBotsDeregister(instanceFlag, botId);
        }
        } else if (sub === "reconcile") {
        await runBotsReconcile(instanceFlag);
      } else {
        console.error(
            "Usage: loxtep bots register|list|get|update|deregister|reconcile --instance <id> …",
        );
        process.exitCode = 1;
      }
      break;
    }
      case "quality-rules":
      await runQualityRules(args.slice(1));
      break;
    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      process.exitCode = 1;
  }
  } // end runCommand
}

// Auto-run only when executed as the CLI bin (skip under Jest imports).
if (process.env.JEST_WORKER_ID === undefined) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(formatCliError(err));
    process.exit(1);
  });
}
