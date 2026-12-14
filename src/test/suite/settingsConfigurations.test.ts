import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { ConfigManager } from "../../config/configManager";

const SETTING_NAME = "configurations";

function settingsConfiguration(name: string, filePattern: string) {
  return {
    name,
    filePatterns: [filePattern],
    matchers: [
      {
        name: "Errors",
        type: "error",
        severity: "high",
        pattern: "ERROR",
      },
    ],
  };
}

function yamlConfiguration(name: string, filePattern: string): string {
  return `version: "1.0"
name: "${name}"
filePatterns:
  - "${filePattern}"
matchers:
  - name: "Errors"
    type: "error"
    severity: "high"
    pattern: "ERROR"
`;
}

suite("VS Code Settings Configurations", () => {
  let temporaryDirectory: string;
  let outputChannel: vscode.OutputChannel;
  let configManager: ConfigManager;
  let previousGlobalValue: unknown;

  const extensionConfiguration = vscode.workspace.getConfiguration(
    "flexible-log-analyzer",
  );

  setup(() => {
    temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), "fla-settings-config-"),
    );
    outputChannel = vscode.window.createOutputChannel(
      "Test Settings Configurations",
    );
    configManager = new ConfigManager(outputChannel);
    previousGlobalValue =
      extensionConfiguration.inspect(SETTING_NAME)?.globalValue;
  });

  teardown(async () => {
    configManager.dispose();
    outputChannel.dispose();
    await extensionConfiguration.update(
      SETTING_NAME,
      previousGlobalValue,
      vscode.ConfigurationTarget.Global,
    );
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  test("Uses a matching settings configuration before YAML", async () => {
    const configPath = path.join(temporaryDirectory, "service.yaml");
    const logPath = path.join(temporaryDirectory, "service.log");
    fs.writeFileSync(
      configPath,
      yamlConfiguration("YAML fallback", "service.log"),
    );
    fs.writeFileSync(logPath, "ERROR: sample\n");

    await extensionConfiguration.update(
      SETTING_NAME,
      [settingsConfiguration("Settings primary", "service.log")],
      vscode.ConfigurationTarget.Global,
    );
    await configManager.loadAllConfigurations();
    await configManager.handleConfigurationFileEvent(configPath, "create");

    const config = await configManager.getConfigForFile(logPath);

    assert.strictEqual(config?.name, "Settings primary");
    assert.strictEqual(
      config?.filePath,
      "settings:Settings primary",
      "Settings configurations should have a stable source identity",
    );
  });

  test("Falls back to YAML when no settings configuration matches", async () => {
    const configPath = path.join(temporaryDirectory, "fallback.yaml");
    const logPath = path.join(temporaryDirectory, "fallback.log");
    fs.writeFileSync(
      configPath,
      yamlConfiguration("YAML fallback", "fallback.log"),
    );
    fs.writeFileSync(logPath, "ERROR: sample\n");

    await extensionConfiguration.update(
      SETTING_NAME,
      [settingsConfiguration("Settings non-match", "other.log")],
      vscode.ConfigurationTarget.Global,
    );
    await configManager.loadAllConfigurations();
    await configManager.handleConfigurationFileEvent(configPath, "create");

    const config = await configManager.getConfigForFile(logPath);

    assert.strictEqual(config?.name, "YAML fallback");
  });

  test("Reloads settings configurations when the setting changes", async () => {
    const logPath = path.join(temporaryDirectory, "reload.log");
    fs.writeFileSync(logPath, "ERROR: sample\n");
    const events: string[] = [];

    await configManager.initialize();
    configManager.onDidChangeConfig((event) => {
      if (event.kind === "settings") {
        events.push(event.path);
      }
    });

    await extensionConfiguration.update(
      SETTING_NAME,
      [settingsConfiguration("Reloaded settings", "reload.log")],
      vscode.ConfigurationTarget.Global,
    );

    const config = await configManager.getConfigForFile(logPath);

    assert.strictEqual(config?.name, "Reloaded settings");
    assert.deepStrictEqual(events, ["flexible-log-analyzer.configurations"]);
  });
});
