import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";
import {
  AutoAnalysisSettings,
  ConfigurationReader,
  getChangeAnalysisDelay,
  isAnalyzableDocument,
  readAutoAnalysisSettings,
  shouldAnalyzeOnChange,
  shouldAutoAnalyze,
} from "../../analysis/autoAnalysis";

function configurationReader(
  values: Record<string, unknown>,
): ConfigurationReader {
  return {
    get<T>(section: string, defaultValue: T): T {
      return (section in values ? values[section] : defaultValue) as T;
    },
  };
}

function fileDocument(
  fileName = "/workspace/sample.log",
): Pick<vscode.TextDocument, "fileName" | "isUntitled" | "uri"> {
  return {
    fileName,
    isUntitled: false,
    uri: vscode.Uri.file(fileName),
  };
}

const enabledSettings: AutoAnalysisSettings = {
  enabled: true,
  analyzeOnChange: true,
  changeDelayMs: 750,
};

const disabledSettings: AutoAnalysisSettings = {
  enabled: false,
  analyzeOnChange: false,
  changeDelayMs: 750,
};

suite("Automatic Analysis Settings", () => {
  test("Uses the enableAutoAnalysis setting", () => {
    const settings = readAutoAnalysisSettings(
      configurationReader({
        enableAutoAnalysis: false,
        enableAutoAnalysisOnChange: false,
      }),
    );

    assert.strictEqual(
      settings.enabled,
      false,
      "enableAutoAnalysis should control auto-analysis",
    );
    assert.strictEqual(
      shouldAutoAnalyze(fileDocument(), settings),
      false,
      "Open analysis should be disabled by enableAutoAnalysis",
    );
  });

  test("Ignores the old autoAnalysis setting name", () => {
    const settings = readAutoAnalysisSettings(
      configurationReader({
        autoAnalysis: false,
        enableAutoAnalysis: true,
        enableAutoAnalysisOnChange: true,
      }),
    );

    assert.strictEqual(
      settings.enabled,
      true,
      "The obsolete autoAnalysis key must not be read",
    );
    assert.strictEqual(
      shouldAutoAnalyze(fileDocument(), settings),
      true,
      "Only enableAutoAnalysis decides whether auto-analysis is on",
    );
  });

  test("Allows auto-analysis when enabled for a log file", () => {
    assert.strictEqual(
      shouldAutoAnalyze(
        fileDocument("/workspace/service.log"),
        enabledSettings,
      ),
      true,
      "A .log file should be analysed automatically",
    );
    assert.strictEqual(
      shouldAutoAnalyze(
        fileDocument("/workspace/service.out"),
        enabledSettings,
      ),
      true,
      "A .out file should be analysed automatically",
    );
    assert.strictEqual(
      shouldAutoAnalyze(
        fileDocument("/workspace/service.txt"),
        enabledSettings,
      ),
      true,
      "A .txt file should be analysed automatically",
    );
    assert.strictEqual(
      shouldAutoAnalyze(fileDocument("/workspace/service"), enabledSettings),
      true,
      "A file without an extension should be analysed automatically",
    );
    assert.strictEqual(
      isAnalyzableDocument(fileDocument("/workspace/yaml-config.yaml")),
      false,
      "A non-log extension should not be analysed automatically",
    );
    assert.strictEqual(
      isAnalyzableDocument(fileDocument("/workspace.with-dots/service")),
      true,
      "A dot in a parent directory must not hide a file without an extension",
    );
  });

  test("Rejects untitled and non-file documents", async () => {
    const untitledDocument = await vscode.workspace.openTextDocument({
      content: "ERROR: untitled content",
      language: "log",
    });

    assert.strictEqual(
      untitledDocument.isUntitled,
      true,
      "The test document should be untitled",
    );
    assert.strictEqual(
      shouldAutoAnalyze(untitledDocument, enabledSettings),
      false,
      "Untitled documents must not be analysed automatically",
    );

    const virtualDocument = {
      fileName: "/virtual/sample.log",
      isUntitled: false,
      uri: vscode.Uri.parse("git:/virtual/sample.log"),
    };
    assert.strictEqual(
      shouldAutoAnalyze(virtualDocument, enabledSettings),
      false,
      "Non-file documents must not be analysed automatically",
    );
  });

  test("Reads the real document through the extension policy", async () => {
    const fixturePath = path.join(
      __dirname,
      "../../../src/test/fixtures/chromium-log-with-ext.log",
    );
    const document = await vscode.workspace.openTextDocument(fixturePath);
    const settings = readAutoAnalysisSettings();

    assert.strictEqual(
      document.uri.scheme,
      "file",
      "The fixture should be a file document",
    );
    assert.strictEqual(
      shouldAutoAnalyze(document, settings),
      true,
      "Default settings should auto-analyse a .log file",
    );
  });

  test("Uses enableAutoAnalysisOnChange for real-time analysis", () => {
    const enabled = readAutoAnalysisSettings(
      configurationReader({
        enableAutoAnalysis: true,
        enableAutoAnalysisOnChange: true,
        changeAnalysisDelay: 250,
      }),
    );
    assert.strictEqual(
      shouldAnalyzeOnChange(enabled),
      true,
      "Change analysis should be enabled",
    );
    assert.strictEqual(
      getChangeAnalysisDelay(enabled),
      250,
      "The configured debounce delay should be used",
    );

    const disabled = readAutoAnalysisSettings(
      configurationReader({
        enableAutoAnalysis: true,
        enableAutoAnalysisOnChange: false,
      }),
    );
    assert.strictEqual(
      shouldAnalyzeOnChange(disabled),
      false,
      "Change analysis should be disabled",
    );
  });

  test("Disabling auto-analysis also disables change analysis", () => {
    assert.strictEqual(
      shouldAnalyzeOnChange(disabledSettings),
      false,
      "Change analysis must follow enableAutoAnalysis",
    );
    assert.strictEqual(
      shouldAnalyzeOnChange({ ...disabledSettings, analyzeOnChange: true }),
      false,
      "enableAutoAnalysis=false wins over enableAutoAnalysisOnChange",
    );
  });
});
