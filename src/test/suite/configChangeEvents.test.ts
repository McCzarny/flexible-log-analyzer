import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import {
  ConfigManager,
  ConfigurationChangeEvent,
} from "../../config/configManager";

function configurationYaml(name: string, filePattern: string): string {
  return `version: "1.0"
name: "${name}"
filePatterns:
  - "${filePattern}"
matchers:
  - name: "Errors"
    type: "error"
    severity: "high"
    pattern: "ERROR"
    minimap: true
`;
}

suite("Configuration Change Events", () => {
  let temporaryDirectory: string;
  let outputChannel: vscode.OutputChannel;
  let configManager: ConfigManager;
  let events: ConfigurationChangeEvent[];

  setup(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "fla-events-"));
    outputChannel = vscode.window.createOutputChannel("Test Config Events");
    configManager = new ConfigManager(outputChannel);
    events = [];
    configManager.onDidChangeConfig((event) => events.push(event));
  });

  teardown(() => {
    configManager.dispose();
    outputChannel.dispose();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  test("Emits a create event and loads the new configuration", async () => {
    const configPath = path.join(temporaryDirectory, "create-event.yaml");
    const logPath = path.join(temporaryDirectory, "create-event.log");
    fs.writeFileSync(
      configPath,
      configurationYaml("Created Config", "create-event.log"),
    );
    fs.writeFileSync(logPath, "ERROR: created\n");

    await configManager.handleConfigurationFileEvent(configPath, "create");

    assert.strictEqual(events.length, 1, "One create event should be emitted");
    assert.strictEqual(
      events[0].path,
      configPath,
      "Event should name the file",
    );
    assert.strictEqual(events[0].kind, "create", "Event kind should be create");
    assert.strictEqual(
      events[0].config?.name,
      "Created Config",
      "Event should expose the loaded configuration",
    );
    assert.strictEqual(
      events[0].error,
      undefined,
      "Create should not report an error",
    );

    const configForFile = await configManager.getConfigForFile(logPath);
    assert.strictEqual(
      configForFile?.name,
      "Created Config",
      "The loaded configuration should be used for matching files",
    );
  });

  test("Emits a change event with the reloaded configuration", async () => {
    const configPath = path.join(temporaryDirectory, "change-event.yaml");
    const logPath = path.join(temporaryDirectory, "change-event.log");
    fs.writeFileSync(
      configPath,
      configurationYaml("Before Change", "change-event.log"),
    );
    fs.writeFileSync(logPath, "ERROR: before\n");

    await configManager.handleConfigurationFileEvent(configPath, "create");
    events = [];

    fs.writeFileSync(
      configPath,
      configurationYaml("After Change", "change-event.log"),
    );
    await configManager.handleConfigurationFileEvent(configPath, "change");

    assert.strictEqual(events.length, 1, "One change event should be emitted");
    assert.strictEqual(events[0].kind, "change", "Event kind should be change");
    assert.strictEqual(
      events[0].config?.name,
      "After Change",
      "Event should expose the newly loaded configuration",
    );

    const configForFile = await configManager.getConfigForFile(logPath);
    assert.strictEqual(
      configForFile?.name,
      "After Change",
      "The reloaded configuration should replace the previous one",
    );
  });

  test("Emits a delete event and stops using the deleted configuration", async () => {
    const configPath = path.join(temporaryDirectory, "delete-event.yaml");
    const logPath = path.join(temporaryDirectory, "delete-event.log");
    fs.writeFileSync(
      configPath,
      configurationYaml("Deleted Config", "delete-event.log"),
    );
    fs.writeFileSync(logPath, "ERROR: deleted\n");

    await configManager.handleConfigurationFileEvent(configPath, "create");
    events = [];

    fs.unlinkSync(configPath);
    await configManager.handleConfigurationFileEvent(configPath, "delete");

    assert.strictEqual(events.length, 1, "One delete event should be emitted");
    assert.strictEqual(events[0].kind, "delete", "Event kind should be delete");
    assert.strictEqual(
      events[0].config,
      undefined,
      "A delete event has no loaded configuration",
    );
    assert.strictEqual(
      events[0].error,
      undefined,
      "Delete should not report an error",
    );

    const configForFile = await configManager.getConfigForFile(logPath);
    assert.strictEqual(
      configForFile,
      undefined,
      "A deleted configuration must not be used for analysis",
    );
  });

  test("Emits an error event when the changed configuration is invalid", async () => {
    const configPath = path.join(temporaryDirectory, "invalid-event.yaml");
    fs.writeFileSync(
      configPath,
      `version: "1.0"
name: "Invalid Config"
filePatterns:
  - "invalid-event.log"
matchers:
  - name: "Broken"
    type: "error"
    severity: "high"
    pattern: "[unterminated"
    minimap: true
`,
    );

    await configManager.handleConfigurationFileEvent(configPath, "create");

    assert.strictEqual(events.length, 1, "One event should be emitted");
    assert.strictEqual(events[0].kind, "create", "Event kind should be create");
    assert.strictEqual(
      events[0].config,
      undefined,
      "An invalid configuration should not be loaded",
    );
    assert.ok(events[0].error, "The event should expose the reload error");

    const logPath = path.join(temporaryDirectory, "invalid-event.log");
    fs.writeFileSync(logPath, "ERROR: invalid\n");
    const configForFile = await configManager.getConfigForFile(logPath);
    assert.strictEqual(
      configForFile,
      undefined,
      "An invalid configuration should not be used",
    );
  });
});
