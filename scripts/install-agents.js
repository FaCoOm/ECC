#!/usr/bin/env node
/**
 * Minimal transformation & selective installation CLI for individual ECC agent profiles.
 *
 * Unlike `agents-core` (which copies the entire `agents/` directory), this tool
 * extracts, transforms, and installs only the requested agent `.md` files.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const AGENTS_SOURCE_DIR = path.join(REPO_ROOT, 'agents');

const TARGET_DEFAULTS = Object.freeze({
  antigravity: {
    getDir: cwd => path.join(cwd, '.agents', 'agents'),
    transform: 'antigravity',
  },
  claude: {
    getDir: () => path.join(os.homedir(), '.claude', 'agents'),
    transform: 'none',
  },
  'claude-project': {
    getDir: cwd => path.join(cwd, '.claude', 'agents'),
    transform: 'none',
  },
  cursor: {
    getDir: cwd => path.join(cwd, '.cursor', 'agents'),
    transform: 'none',
  },
  copilot: {
    getDir: cwd => path.join(cwd, '.github', 'agents'),
    transform: 'copilot',
  },
  codex: {
    getDir: () => path.join(os.homedir(), '.codex', 'agents'),
    transform: 'none',
  },
  qwen: {
    getDir: () => path.join(os.homedir(), '.qwen', 'agents'),
    transform: 'qwen',
  },
  codebuddy: {
    getDir: cwd => path.join(cwd, '.codebuddy', 'agents'),
    transform: 'none',
  },
  joycode: {
    getDir: cwd => path.join(cwd, '.joycode', 'agents'),
    transform: 'none',
  },
  zed: {
    getDir: cwd => path.join(cwd, '.zed', 'agents'),
    transform: 'none',
  },
});

function showHelp() {
  console.log(`Install and transform individual ECC agent profiles

Usage:
  node scripts/install-agents.js --list [--json]
  node scripts/install-agents.js --agents <id[,id...]> [--target <target>] [options]

Options:
  --agents <ids>      Comma-separated or repeatable agent IDs (e.g. planner,code-reviewer)
  --agent <id>        Alias for --agents
  --list              List all available agent profile IDs under agents/
  --target <target>   Target harness (default: antigravity)
                      Supported: ${Object.keys(TARGET_DEFAULTS).join(', ')}
  --out <dir>         Explicit destination directory (overrides --target default path)
  --runtime <mode>    Antigravity tool-name runtime: project | cli | editor (default: project)
  --model <name>      Override frontmatter model field after target transformation
  --dry-run           Preview operations without writing files
  --json              Emit machine-readable JSON
  --help, -h          Show this help text
`);
}

function requireValue(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value === '' || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function normalizeAgentId(raw) {
  return String(raw || '')
    .trim()
    .replace(/^agents[\\/]/, '')
    .replace(/\.md$/i, '');
}

function parseArgs(argv) {
  let state = {
    agentIds: [],
    target: 'antigravity',
    outDir: null,
    runtime: 'project',
    model: null,
    list: false,
    dryRun: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      state = { ...state, help: true };
    } else if (arg === '--list') {
      state = { ...state, list: true };
    } else if (arg === '--dry-run') {
      state = { ...state, dryRun: true };
    } else if (arg === '--json') {
      state = { ...state, json: true };
    } else if (arg === '--agents' || arg === '--agent') {
      const raw = requireValue(argv, i, arg);
      const ids = raw.split(',').map(normalizeAgentId).filter(Boolean);
      state = { ...state, agentIds: [...new Set([...state.agentIds, ...ids])] };
      i += 1;
    } else if (arg === '--target') {
      state = { ...state, target: requireValue(argv, i, '--target') };
      i += 1;
    } else if (arg === '--out') {
      state = { ...state, outDir: requireValue(argv, i, '--out') };
      i += 1;
    } else if (arg === '--runtime') {
      state = { ...state, runtime: requireValue(argv, i, '--runtime') };
      i += 1;
    } else if (arg === '--model') {
      state = { ...state, model: requireValue(argv, i, '--model') };
      i += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return state;
}

function listAvailableAgents() {
  if (!fs.existsSync(AGENTS_SOURCE_DIR)) {
    throw new Error(`Agents directory not found: ${AGENTS_SOURCE_DIR}`);
  }
  return fs.readdirSync(AGENTS_SOURCE_DIR, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => entry.name.replace(/\.md$/i, ''))
    .sort();
}

function applyModelOverride(content, model) {
  if (!model) {
    return content;
  }
  const match = String(content).match(/^---(\r?\n)([\s\S]*?)\r?\n---(\r?\n)/);
  if (!match) {
    return content;
  }
  const yaml = require('js-yaml');
  const frontmatter = yaml.load(match[2]);
  if (!frontmatter || typeof frontmatter !== 'object' || Array.isArray(frontmatter)) {
    return content;
  }
  const updated = { ...frontmatter, model };
  const eol = match[1];
  const serialized = yaml.dump(updated, { lineWidth: -1, noRefs: true })
    .trimEnd()
    .replace(/\n/g, eol);
  return `---${eol}${serialized}${eol}---${match[3]}${content.slice(match[0].length)}`;
}

function transformAgentContent(content, { target, runtime, model, sourceRelativePath }) {
  const targetConfig = TARGET_DEFAULTS[target];
  let transformed = content;

  if (targetConfig.transform === 'antigravity') {
    const { adaptAntigravityAgent } = require('./lib/install/antigravity-agent');
    transformed = adaptAntigravityAgent(content, sourceRelativePath, { runtime });
  } else if (targetConfig.transform === 'copilot') {
    const { adaptCopilotAgent } = require('./lib/install/copilot-agent');
    transformed = adaptCopilotAgent(content, sourceRelativePath);
  } else if (targetConfig.transform === 'qwen') {
    const { adaptFrontmatter } = require('./qwen-adapt-agents');
    transformed = adaptFrontmatter(content).text;
  }

  return applyModelOverride(transformed, model);
}

function resolveOperations(options, availableAgents, cwd) {
  const targetConfig = TARGET_DEFAULTS[options.target];
  if (!targetConfig) {
    throw new Error(
      `Unsupported target "${options.target}". Supported: ${Object.keys(TARGET_DEFAULTS).join(', ')}`
    );
  }

  if (options.agentIds.length === 0) {
    throw new Error('Specify at least one agent with --agents <id[,id...]> or use --list');
  }

  const availableSet = new Set(availableAgents);
  const destinationDir = options.outDir
    ? path.resolve(cwd, options.outDir)
    : targetConfig.getDir(cwd);

  return options.agentIds.map(agentId => {
    if (!availableSet.has(agentId)) {
      throw new Error(`Unknown agent "${agentId}". Run with --list to see available agents.`);
    }
    const sourceRelativePath = `agents/${agentId}.md`;
    const sourcePath = path.join(AGENTS_SOURCE_DIR, `${agentId}.md`);
    const destinationPath = path.join(destinationDir, `${agentId}.md`);
    const rawContent = fs.readFileSync(sourcePath, 'utf8');
    const content = transformAgentContent(rawContent, {
      target: options.target,
      runtime: options.runtime,
      model: options.model,
      sourceRelativePath,
    });
    return {
      agentId,
      sourceRelativePath,
      destinationPath,
      content,
    };
  });
}

function executeOperations(operations, dryRun) {
  if (dryRun) {
    return;
  }
  for (const op of operations) {
    fs.mkdirSync(path.dirname(op.destinationPath), { recursive: true });
    fs.writeFileSync(op.destinationPath, op.content, 'utf8');
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    showHelp();
    return;
  }

  const availableAgents = listAvailableAgents();
  if (options.list) {
    if (options.json) {
      console.log(JSON.stringify({ count: availableAgents.length, agents: availableAgents }, null, 2));
    } else {
      console.log(`Available agents (${availableAgents.length}):`);
      for (const id of availableAgents) {
        console.log(`  - ${id}`);
      }
    }
    return;
  }

  const operations = resolveOperations(options, availableAgents, process.cwd());
  executeOperations(operations, options.dryRun);

  const summary = {
    dryRun: options.dryRun,
    target: options.target,
    runtime: options.target === 'antigravity' ? options.runtime : undefined,
    model: options.model || undefined,
    operations: operations.map(({ agentId, sourceRelativePath, destinationPath }) => ({
      agentId,
      sourceRelativePath,
      destinationPath,
    })),
  };

  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  console.log(`${options.dryRun ? 'Dry-run:' : 'Installed'} ${operations.length} agent(s) for ${options.target}:`);
  for (const op of operations) {
    console.log(`  - ${op.agentId} -> ${op.destinationPath}`);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

module.exports = {
  TARGET_DEFAULTS,
  parseArgs,
  listAvailableAgents,
  transformAgentContent,
  resolveOperations,
  executeOperations,
};
