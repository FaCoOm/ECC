'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '../..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'install-agents.js');

function runCli(args, cwd = REPO_ROOT) {
  return execFileSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function testListAgents() {
  const out = runCli(['--list', '--json']);
  const parsed = JSON.parse(out);
  assert.ok(Array.isArray(parsed.agents), 'expected agents array');
  assert.ok(parsed.agents.includes('planner'), 'expected planner in agents list');
  assert.ok(parsed.agents.includes('code-reviewer'), 'expected code-reviewer in agents list');
}

function testDryRunAntigravitySingleAgent() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-install-agents-dry-'));
  try {
    const out = runCli([
      '--agents', 'planner',
      '--target', 'antigravity',
      '--dry-run',
      '--json',
    ], tmpDir);
    const parsed = JSON.parse(out);
    assert.strictEqual(parsed.dryRun, true);
    assert.strictEqual(parsed.target, 'antigravity');
    assert.strictEqual(parsed.operations.length, 1);
    assert.strictEqual(parsed.operations[0].agentId, 'planner');
    assert.strictEqual(
      fs.existsSync(path.join(tmpDir, '.agents', 'agents', 'planner.md')),
      false,
      'dry-run must not write files'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function testApplyAntigravityWithTransformAndModelOverride() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-install-agents-apply-'));
  try {
    const out = runCli([
      '--agents', 'planner,architect',
      '--target', 'antigravity',
      '--runtime', 'cli',
      '--model', 'inherit',
      '--json',
    ], tmpDir);
    const parsed = JSON.parse(out);
    assert.strictEqual(parsed.dryRun, false);
    assert.strictEqual(parsed.operations.length, 2);

    const plannerPath = path.join(tmpDir, '.agents', 'agents', 'planner.md');
    const architectPath = path.join(tmpDir, '.agents', 'agents', 'architect.md');
    assert.ok(fs.existsSync(plannerPath), 'planner.md should be written');
    assert.ok(fs.existsSync(architectPath), 'architect.md should be written');

    const plannerContent = fs.readFileSync(plannerPath, 'utf8');
    assert.ok(plannerContent.includes('model: inherit'), 'model override should apply');
    assert.ok(plannerContent.includes('read_file'), 'CLI runtime tool mapping should apply');
    assert.ok(!plannerContent.includes('color:'), 'Claude color field should be stripped');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function testUnknownAgentFails() {
  assert.throws(() => {
    runCli(['--agents', 'nonexistent-agent-xyz', '--dry-run']);
  }, /Unknown agent/);
}

testListAgents();
testDryRunAntigravitySingleAgent();
testApplyAntigravityWithTransformAndModelOverride();
testUnknownAgentFails();
console.log('All install-agents tests passed.');
