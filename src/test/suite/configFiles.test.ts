import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import {
  CONFIGURATION_DIRECTORY,
  CONFIGURATION_TEMPLATE_FILE,
  createConfigurationTemplate,
  getGlobalConfigurationPath,
  listConfigurationFiles,
  listWorkspaceConfigurationFiles,
} from "../../config/configFiles";

function workspaceFolder(
  root: string,
  name: string,
  index = 0,
): vscode.WorkspaceFolder {
  return {
    uri: vscode.Uri.file(root),
    name,
    index,
  };
}

suite("Configuration File Commands", () => {
  let temporaryDirectory: string;

  setup(() => {
    temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), "fla-config-files-"),
    );
  });

  teardown(() => {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  test("Returns no configuration files without a workspace folder", async () => {
    const missingGlobalPath = path.join(
      temporaryDirectory,
      "home",
      ".logconfig",
    );

    const entries = await listConfigurationFiles(undefined, missingGlobalPath);

    assert.deepStrictEqual(
      entries,
      [],
      "Missing workspace folders and a missing global config should produce no entries",
    );
  });

  test("Returns no configuration files when a workspace has no .logconfig", async () => {
    const folderRoot = path.join(temporaryDirectory, "workspace");
    fs.mkdirSync(folderRoot, { recursive: true });

    const entries = await listConfigurationFiles(
      [workspaceFolder(folderRoot, "workspace")],
      path.join(temporaryDirectory, "missing-global", ".logconfig"),
    );

    assert.deepStrictEqual(
      entries,
      [],
      "A workspace without .logconfig should produce no entries",
    );
  });

  test("Lists configuration files from every workspace folder and the global file", async () => {
    const firstRoot = path.join(temporaryDirectory, "first");
    const secondRoot = path.join(temporaryDirectory, "second");
    const firstConfigDir = path.join(firstRoot, CONFIGURATION_DIRECTORY);
    const secondConfigDir = path.join(secondRoot, CONFIGURATION_DIRECTORY);

    fs.mkdirSync(firstConfigDir, { recursive: true });
    fs.mkdirSync(secondConfigDir, { recursive: true });
    fs.writeFileSync(path.join(firstConfigDir, "alpha.yaml"), "version: '1.0'");
    fs.writeFileSync(path.join(secondConfigDir, "beta.yml"), "version: '1.0'");

    const globalDirectory = path.join(temporaryDirectory, "home");
    fs.mkdirSync(globalDirectory, { recursive: true });
    const globalPath = getGlobalConfigurationPath(globalDirectory);
    fs.writeFileSync(globalPath, "version: '1.0'");

    const entries = await listConfigurationFiles(
      [
        workspaceFolder(firstRoot, "first"),
        workspaceFolder(secondRoot, "second", 1),
      ],
      globalPath,
    );

    const labels = entries.map((entry) => entry.label);
    assert.ok(labels.includes("alpha.yaml"), "Should list the first workspace");
    assert.ok(labels.includes("beta.yml"), "Should list the second workspace");
    assert.ok(labels.includes("~/.logconfig"), "Should list the global config");

    const workspaceEntries = entries.filter(
      (entry) => entry.source === "workspace",
    );
    assert.strictEqual(
      workspaceEntries.length,
      2,
      "Both workspace folders should contribute a configuration",
    );

    const globalEntry = entries.find((entry) => entry.source === "global");
    assert.strictEqual(
      globalEntry?.uri.fsPath,
      vscode.Uri.file(globalPath).fsPath,
      "The global entry should point at ~/.logconfig",
    );
  });

  test("Lists only YAML files as workspace configurations", async () => {
    const folderRoot = path.join(temporaryDirectory, "workspace");
    const configDirectory = path.join(folderRoot, CONFIGURATION_DIRECTORY);
    fs.mkdirSync(configDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(configDirectory, "valid.yaml"),
      "version: '1.0'",
    );
    fs.writeFileSync(path.join(configDirectory, "notes.txt"), "not a config");
    fs.mkdirSync(path.join(configDirectory, "nested.yaml"));

    const entries = await listWorkspaceConfigurationFiles([
      workspaceFolder(folderRoot, "workspace"),
    ]);

    assert.deepStrictEqual(
      entries.map((entry) => entry.label),
      ["valid.yaml"],
      "Only YAML files should be listed",
    );
  });

  test("Does not overwrite an existing example.yaml template", async () => {
    const folderRoot = path.join(temporaryDirectory, "workspace");
    fs.mkdirSync(folderRoot, { recursive: true });
    const folderUri = vscode.Uri.file(folderRoot);

    const first = await createConfigurationTemplate(folderUri, "first: true\n");
    assert.strictEqual(
      first.created,
      true,
      "The first template should be written",
    );
    assert.strictEqual(
      path.basename(first.uri.fsPath),
      CONFIGURATION_TEMPLATE_FILE,
      "The template should be named example.yaml",
    );

    const second = await createConfigurationTemplate(
      folderUri,
      "second: true\n",
    );
    assert.strictEqual(
      second.created,
      false,
      "An existing template must not be overwritten",
    );
    assert.strictEqual(
      second.uri.fsPath,
      first.uri.fsPath,
      "The existing template should be returned",
    );

    const written = await vscode.workspace.fs.readFile(first.uri);
    assert.strictEqual(
      Buffer.from(written).toString("utf8"),
      "first: true\n",
      "The original template content should be preserved",
    );
  });
});
